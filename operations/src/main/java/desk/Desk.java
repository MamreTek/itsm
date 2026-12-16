package desk;

import static desk.Model.require;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import java.sql.*;
import java.time.*;
import java.util.*;
import org.activiti.engine.*;

final class Desk implements AutoCloseable {
  static final ObjectMapper JSON = new ObjectMapper();

  static ObjectNode obj() {
    return JSON.createObjectNode();
  }

  static String str(JsonNode n, String k) {
    return n.path(k).asText("").trim();
  }

  static String text(JsonNode n, String k, int max) {
    var v = str(n, k);
    require(
        n.path(k).isTextual() && !v.isBlank() && v.length() <= max,
        "请检查必填字段 " + k + "（最多 " + max + " 字符）");
    return v;
  }

  static ObjectNode find(JsonNode array, String key, String id) {
    for (var item : array) if (str(item, key).equals(id)) return (ObjectNode) item;
    throw new IllegalArgumentException("找不到记录：" + id);
  }

  static class Conflict extends RuntimeException {
    Conflict(String message) {
      super(message);
    }
  }

  static void check(boolean ok, String message) {
    if (!ok) throw new Conflict(message);
  }

  final ProcessEngine engine;
  private final RepositoryService repo;
  private final RuntimeService runtime;
  private final TaskService tasks;
  private final String db;
  static final List<String> people = List.of("林晨", "周宁", "陈澈", "苏敏");
  static final List<String> types = List.of("事件", "请求", "问题", "变更", "发布");
  static final List<String> priorities = List.of("P1", "P2", "P3", "P4");
  static final List<String> assets =
      List.of(
          "db-order-01",
          "api-gw-02",
          "redis-cart-03",
          "web-shop-01",
          "k8s-pay-02",
          "oss-backup-04");

  Desk(String db) throws Exception {
    this.db = db;
    engine =
        ProcessEngineConfiguration.createStandaloneProcessEngineConfiguration()
            .setJdbcDriver("org.h2.Driver")
            .setJdbcUrl(db)
            .setJdbcUsername("sa")
            .setJdbcPassword("")
            .setDatabaseSchemaUpdate("true")
            .setAsyncExecutorActivate(false)
            .buildProcessEngine();
    repo = engine.getRepositoryService();
    runtime = engine.getRuntimeService();
    tasks = engine.getTaskService();
    try (var c = connect();
        var q = c.createStatement()) {
      q.execute("CREATE TABLE IF NOT EXISTS OPS_STATE (ID INT PRIMARY KEY, BODY CLOB NOT NULL)");
      try (var rs = q.executeQuery("SELECT ID FROM OPS_STATE WHERE ID=1")) {
        if (!rs.next())
          try (var init = c.prepareStatement("INSERT INTO OPS_STATE VALUES(1,?)")) {
            init.setString(1, initial().toString());
            init.executeUpdate();
          }
      }
    }
    seed();
    // Existing demo stores gain the library and sample without modifying any deployed versions.
    var snapshot = read();
    if (!snapshot.has("scripts")) {
      engine
          .getManagementService()
          .executeCommand(
              ctx -> {
                try {
                  var c = ctx.getDbSqlSession().getSqlSession().getConnection();
                  var s = read(c);
                  Scripts.initialize(s);
                  var sample =
                      Templates.template(
                          "inspect_host",
                          "主机容量巡检",
                          "请求",
                          "依次模拟执行 Shell 和 Python 3 脚本，最后由申请人确认巡检结果。",
                          "mount",
                          "挂载路径");
                  String key = "inspect_host";
                  if (s.path("services").findValuesAsText("key").contains(key))
                    key = "inspect_" + UUID.randomUUID().toString().replace("-", "");
                  var body = obj().put("key", key);
                  body.set("draft", sample);
                  service(s, body, "publish");
                  store(c, s.put("revision", s.path("revision").asInt() + 1));
                  return null;
                } catch (Exception e) {
                  throw new IllegalStateException(e);
                }
              });
    }
  }

  Connection connect() throws SQLException {
    return DriverManager.getConnection(db, "sa", "");
  }

  public void close() {
    engine.close();
  }

  ObjectNode initial() {
    var s = obj().put("revision", 0).put("ready", false);
    s.putArray("services");
    s.putArray("tickets");
    s.set("assets", JSON.valueToTree(assets));
    s.set("people", JSON.valueToTree(people));
    var sla = s.putObject("sla");
    for (int i = 0; i < 4; i++)
      sla.putObject(priorities.get(i))
          .put("response", new int[] {5, 15, 60, 240}[i])
          .put("resolve", new int[] {30, 120, 480, 1440}[i]);
    var alerts = s.putArray("alerts");
    String[] messages = {"订单主库复制延迟超过 90 秒", "网关 5xx 错误率持续升高", "购物车缓存内存占用 93%", "商城首页首屏响应超过 3 秒"};
    for (int i = 0; i < 4; i++)
      alerts
          .addObject()
          .put("id", "ALT-35" + i)
          .put("asset", assets.get(i))
          .put("title", messages[i])
          .put("priority", i < 2 ? "P1" : "P2");
    return s;
  }

  ObjectNode read(Connection c) throws Exception {
    try (var q = c.createStatement();
        var rs = q.executeQuery("SELECT BODY FROM OPS_STATE WHERE ID=1")) {
      rs.next();
      var s = (ObjectNode) JSON.readTree(rs.getString(1));
      // A completed task only closes a ticket when the engine instance has actually ended.
      var finished =
          new HashSet<>(
              engine
                  .getHistoryService()
                  .createHistoricProcessInstanceQuery()
                  .finished()
                  .list()
                  .stream()
                  .filter(p -> p.getDeleteReason() == null && p.getEndActivityId() != null)
                  .map(p -> p.getId())
                  .toList());
      for (var t : s.path("tickets"))
        if (t.has("lastCompletion") && !t.has("closed") && finished.contains(str(t, "instance")))
          ((ObjectNode) t).put("closed", str(t, "lastCompletion")).put("status", "已交付");
      return s;
    }
  }

  ObjectNode read() {
    try (var c = connect()) {
      return read(c);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  // Join the engine transaction so an invalid transition cannot leave a partial ticket.
  synchronized String write(String action, ObjectNode body) {
    return engine
        .getManagementService()
        .executeCommand(
            ctx -> {
              var c = ctx.getDbSqlSession().getSqlSession().getConnection();
              try {
                var s = read(c);
                int rev = s.path("revision").asInt();
                check(
                    body.path("revision").isInt() && body.path("revision").asInt(-1) == rev,
                    "数据已更新，请刷新后核对再提交");
                String result =
                    switch (action) {
                      case "save", "publish", "bind" -> service(s, body, action);
                      case "script-save", "script-publish", "script-archive" ->
                          Scripts.command(s, body, action);
                      case "create" -> create(s, body, Instant.now());
                      case "act" -> act(s, body);
                      case "sla" -> {
                        var p = text(body, "priority", 2);
                        require(
                            body.path("response").isInt() && body.path("resolve").isInt(),
                            "时限必须为整数");
                        int response = body.path("response").asInt(),
                            resolve = body.path("resolve").asInt();
                        require(
                            priorities.contains(p)
                                && response >= 1
                                && resolve > response
                                && resolve <= 43200,
                            "响应时间必须为正数，解决时间须更长且不超过 30 天");
                        s.withObject("/sla")
                            .putObject(p)
                            .put("response", response)
                            .put("resolve", resolve);
                        yield p;
                      }
                      default -> throw new IllegalArgumentException("未知命令");
                    };
                s.put("revision", rev + 1);
                store(c, s);
                return result;
              } catch (RuntimeException e) {
                throw e;
              } catch (Exception e) {
                throw new IllegalStateException(e);
              }
            });
  }

  void store(Connection c, ObjectNode s) throws Exception {
    try (var update = c.prepareStatement("UPDATE OPS_STATE SET BODY=? WHERE ID=1")) {
      update.setString(1, s.toString());
      update.executeUpdate();
    }
  }

  static ObjectNode version(JsonNode service, int number) {
    require(number > 0 && number <= service.path("versions").size(), "请选择有效的发布版本");
    return (ObjectNode) service.path("versions").get(number - 1);
  }

  static Model validate(JsonNode s, JsonNode d) {
    text(d, "name", 45);
    text(d, "description", 200);
    require(types.contains(str(d, "type")), "请选择工单类型");
    var keys = new HashSet<String>();
    require(d.path("fields").isArray() && d.path("fields").size() <= 20, "最多 20 个申请字段");
    for (var f : d.path("fields")) {
      String k = text(f, "key", 36);
      require(
          k.matches("[a-z][a-z0-9_]*") && !k.equals("constructor") && keys.add(k),
          "字段标识需要小写字母开头且不重复：" + k);
      text(f, "label", 40);
      var kind = text(f, "kind", 10);
      require(
          Set.of("text", "number", "select").contains(kind) && f.path("required").isBoolean(),
          "请检查字段类型");
      if (kind.equals("select")) {
        var list = Arrays.asList(text(f, "options", 500).split(",", -1));
        require(
            list.size() >= 2
                && list.stream().allMatch(v -> !v.isBlank() && v.equals(v.trim()))
                && new HashSet<>(list).size() == list.size(),
            "枚举需至少两项，用英文逗号分隔，不可重复或有首尾空格");
      }
    }
    var model = new Model(text(d, "xml", 300000));
    for (var n : model.steps.values())
      if (n.kind().equals("script")) Scripts.validate(s, d.path("fields"), n);
      else if (n.kind().equals("job"))
        require(
            keys.contains(n.input())
                && find(d.path("fields"), "key", n.input()).path("required").asBoolean(),
            "复检任务需关联必填字段：" + n.label());
    return model;
  }

  String service(ObjectNode s, ObjectNode b, String action) {
    String key = text(b, "key", 50);
    require(key.matches("[a-z][a-z0-9_]{1,49}"), "服务标识格式错误");
    var services = s.withArray("services");
    ObjectNode item = null;
    for (var v : services) if (str(v, "key").equals(key)) item = (ObjectNode) v;
    if (item == null) {
      require(!action.equals("bind"), "服务不存在");
      item = services.addObject().put("key", key).put("active", 0);
      item.putArray("versions");
    }
    if (action.equals("bind")) {
      int v = b.path("version").asInt(-1);
      if (v != 0) version(item, v);
      item.put("active", v);
      return key;
    }
    require(b.get("draft") instanceof ObjectNode, "草稿为空");
    var draft = (ObjectNode) b.get("draft");
    draft.retain("name", "description", "fields", "type", "xml");
    text(draft, "name", 45);
    text(draft, "xml", 300000);
    require(
        draft.path("fields").isArray()
            && draft.path("fields").size() <= 20
            && types.contains(str(draft, "type")),
        "请检查表单或工单类型");
    require(draft.path("description").isTextual(), "请检查服务说明格式");
    for (var f : draft.path("fields")) {
      require(
          f.isObject()
              && f.path("label").isTextual()
              && f.path("key").isTextual()
              && f.path("required").isBoolean()
              && f.path("options").isTextual()
              && Set.of("text", "select", "number").contains(str(f, "kind")),
          "请检查字段结构");
    }
    item.set("draft", draft);
    if (action.equals("publish")) {
      var model = validate(s, draft);
      var deployment =
          repo.createDeployment()
              .name(key)
              .addString(key + ".bpmn20.xml", model.executable(key))
              .deploy();
      var versions = item.withArray("versions");
      var v =
          draft
              .deepCopy()
              .put("deployment", deployment.getId())
              .put("version", versions.size() + 1)
              .put("published", Instant.now().toString());
      versions.add(v);
      if (versions.size() == 1) item.put("active", 1);
    }
    return key;
  }

  static void event(ObjectNode ticket, String actor, String note, String node, Instant at) {
    ticket
        .withArray("events")
        .addObject()
        .put("actor", actor)
        .put("note", note)
        .put("node", node)
        .put("at", at.toString());
  }

  String create(ObjectNode s, ObjectNode b, Instant now) {
    var service = find(s.path("services"), "key", str(b, "key"));
    int active = service.path("active").asInt();
    check(active != 0 && active == b.path("version").asInt(), "目录受理版本已变化");
    var v = version(service, active);
    var values = b.path("values");
    require(values.isObject(), "缺少表单");
    values.fieldNames().forEachRemaining(k -> find(v.get("fields"), "key", k));
    for (var f : v.path("fields")) {
      var key = str(f, "key");
      var value = str(values, key);
      require(
          !values.has(key)
              || values.get(key).isTextual()
              || values.get(key).isNumber()
              || (!f.path("required").asBoolean() && values.get(key).isNull()),
          "字段类型不正确：" + key);
      if (value.isBlank() && !f.path("required").asBoolean()) continue;
      boolean ok = !value.isBlank() && value.length() <= 1000 && values.get(key).isValueNode();
      if (str(f, "kind").equals("select"))
        ok &= Arrays.asList(str(f, "options").split(",")).contains(value);
      if (str(f, "kind").equals("number")) ok &= value.matches("-?[0-9]{1,14}(\\.[0-9]{1,6})?");
      require(ok, "请检查 " + str(f, "label"));
    }
    var tickets = s.withArray("tickets");
    String type = str(v, "type"),
        key = str(service, "key"),
        priority = text(b, "priority", 2),
        actor = text(b, "actor", 20),
        asset = text(b, "asset", 60);
    require(
        people.contains(actor) && assets.contains(asset) && priorities.contains(priority),
        "人员、配置项或优先级无效");
    String title = text(b, "title", 100), alert = str(b, "alert"), related = str(b, "related");
    if (!related.isEmpty()) find(tickets, "id", related);
    require(!b.has("risk") || b.path("risk").isBoolean(), "风险标识无效");
    if (!alert.isBlank()) {
      var origin = find(s.path("alerts"), "id", alert);
      require(
          type.equals("事件")
              && asset.equals(str(origin, "asset"))
              && priority.equals(str(origin, "priority")),
          "告警关联信息不符");
      check(str(origin, "ticket").isEmpty(), "告警已关联工单 " + str(origin, "ticket"));
    }
    String id =
        List.of("INC", "REQ", "PRB", "CHG", "REL").get(types.indexOf(type))
            + "-"
            + (10421 + tickets.size());
    var ticket =
        obj()
            .put("id", id)
            .put("key", key)
            .put("title", title)
            .put("asset", asset)
            .put("type", type)
            .put("version", active)
            .put("priority", priority)
            .put("actor", actor)
            .put("created", now.toString())
            .put("alert", alert)
            .put("related", related)
            .put("risk", b.path("risk").asBoolean())
            .put("status", "处理中");
    if (type.equals("变更")) {
      Instant start = Instant.parse(text(b, "start", 40)), end = Instant.parse(text(b, "end", 40));
      require(end.isAfter(start) && start.isAfter(now), "变更窗口需在未来，结束应晚于开始");
      for (var other : tickets)
        if (asset.equals(str(other, "asset")) && other.has("start") && !other.has("closed"))
          check(
              !end.isAfter(Instant.parse(str(other, "start")))
                  || !start.isBefore(Instant.parse(str(other, "end"))),
              "变更时间与 " + str(other, "id") + " 冲突，请调整窗口");
      ticket.put("start", start.toString()).put("end", end.toString());
    }
    var policy = s.path("sla").path(priority);
    ticket
        .put("due", now.plusSeconds(60L * policy.path("resolve").asInt()).toString())
        .put("respondBy", now.plusSeconds(60L * policy.path("response").asInt()).toString());
    ticket.set("values", values);
    ticket.putObject("owners");
    ticket.putObject("checks");
    var definition =
        repo.createProcessDefinitionQuery().deploymentId(str(v, "deployment")).singleResult();
    var instance =
        runtime.startProcessInstanceById(
            definition.getId(),
            id,
            Map.of(
                "requester",
                actor,
                "urgent",
                priority.equals("P1"),
                "production",
                !asset.startsWith("web-"),
                "highRisk",
                ticket.path("risk").asBoolean()));
    ticket.put("instance", instance.getId());
    event(ticket, actor, "提交" + type + " · " + str(v, "name") + " v" + active, "", now);
    tickets.insert(0, ticket);
    if (!alert.isEmpty()) find(s.path("alerts"), "id", alert).put("ticket", id);
    return id;
  }

  Model model(JsonNode s, JsonNode t) {
    return new Model(
        str(
            version(find(s.path("services"), "key", str(t, "key")), t.path("version").asInt()),
            "xml"));
  }

  static String owner(JsonNode t, Model.Step step) {
    var value = str(t.path("owners"), step.id());
    return !value.isEmpty() ? value : step.owner().equals("申请人") ? str(t, "actor") : step.owner();
  }

  synchronized ObjectNode state() {
    var s = read();
    var all = tasks.createTaskQuery().active().list();
    for (var item : s.path("tickets")) {
      var t = (ObjectNode) item;
      var list = t.putArray("tasks");
      var model = model(s, t);
      for (var task : all)
        if (task.getProcessInstanceId().equals(str(t, "instance"))) {
          var n = model.steps.get(task.getTaskDefinitionKey());
          list.addObject()
              .put("id", task.getId())
              .put("node", n.id())
              .put("name", n.label())
              .put("owner", task.getAssignee() != null ? task.getAssignee() : owner(t, n))
              .put("kind", n.kind())
              .put("input", n.input())
              .put("scriptId", n.scriptId())
              .put("scriptVersion", n.scriptVersion());
        }
      if (list.isEmpty() && !t.has("closed"))
        throw new IllegalStateException("Instance has no pending task: " + str(t, "id"));
    }
    return s;
  }

  String act(ObjectNode s, ObjectNode b) {
    var t = find(s.path("tickets"), "id", str(b, "id"));
    String actor = text(b, "actor", 20),
        id = str(t, "id"),
        instance = str(t, "instance"),
        action = text(b, "action", 20),
        note = text(b, "note", 500);
    require(people.contains(actor), "未知人员");
    check(!t.has("closed"), "工单已结束");
    var task =
        tasks
            .createTaskQuery()
            .processInstanceId(instance)
            .taskId(text(b, "task", 80))
            .singleResult();
    check(task != null, "此任务已结束，请刷新");
    String node = task.getTaskDefinitionKey();
    var n = model(s, t).steps.get(node);
    var now = Instant.now();
    String prefix = n.label() + " · ";
    if (action.equals("remind")) {
      event(t, actor, prefix + "催办 " + owner(t, n) + " · " + note, node, now);
      return id;
    }
    require(
        actor.equals(task.getAssignee() != null ? task.getAssignee() : owner(t, n)),
        "请切换至当前处理人的演示视角");
    if (action.equals("transfer")) {
      var to = text(b, "to", 20);
      require(people.contains(to) && !actor.equals(to), "请选择其他处理人");
      tasks.setAssignee(task.getId(), to);
      t.withObject("/owners").put(node, to);
      t.withObject("/claimed").remove(node);
      event(t, actor, prefix + "转交 " + to + " · " + note, node, now);
      return id;
    }
    if (!t.has("responded")) t.put("responded", now.toString());
    if (action.equals("claim")) {
      check(!t.path("claimed").has(node), "已接单");
      t.withObject("/claimed").put(node, actor);
      tasks.setAssignee(task.getId(), actor);
      event(t, actor, prefix + "接单 · " + note, node, now);
      return id;
    }
    if (action.equals("stop") && Set.of("job", "script").contains(n.kind())) {
      var stage = str(t.path("checks").path(node), "stage");
      check(stage.equals("fail") || stage.equals("attention"), "仅已核实的失败和异常可终止");
      runtime.deleteProcessInstance(instance, "undelivered");
      t.put("status", "未交付").put("closed", now.toString());
      event(t, actor, prefix + "终止交付 · " + note, node, now);
      return id;
    }
    boolean decision = Set.of("approval", "accept").contains(n.kind());
    if (decision && action.equals("reject")) {
      runtime.deleteProcessInstance(instance, "rejected");
      t.put("status", "已拒绝").put("closed", now.toString());
      event(t, actor, prefix + "拒绝 · " + note, node, now);
      return id;
    }
    if (n.kind().equals("script")) {
      boolean passed = Scripts.run(s, t, b, n, actor, task.getId(), note, now);
      refreshStatus(t);
      if (!passed) return id;
    } else if (n.kind().equals("job")) {
      var job = t.withObject("/checks").withObject("/" + node);
      int attempt = job.path("attempt").asInt(1);
      check(b.path("attempt").asInt() == attempt, "作业尝试已变更");
      String stage = str(job, "stage");
      String result =
          switch (stage) {
            case "unknown" ->
                switch (action) {
                  case "confirmPass" -> "pass";
                  case "confirmFail" -> "fail";
                  case "confirmAttention" -> "attention";
                  default -> "";
                };
            case "fail", "attention" -> action.equals("retry") && attempt < 5 ? "retry" : "";
            default ->
                Set.of("pass", "fail", "unknown", "attention").contains(action) ? action : "";
          };
      check(!result.isEmpty(), "请先核对原尝试或检查重试次数");
      String message =
          switch (result) {
            case "pass" -> "技术成功 · 检查合格";
            case "fail" -> "技术失败";
            case "attention" -> "技术成功 · 检查需关注";
            case "retry" -> "重新复检";
            default -> "结果未知";
          };
      if (result.equals("retry")) attempt++;
      job.put("stage", result).put("attempt", attempt).put("summary", message);
      event(
          t,
          actor,
          prefix
              + "#"
              + attempt
              + " · "
              + n.input()
              + " = "
              + str(t.path("values"), n.input())
              + " · "
              + message
              + " · "
              + note,
          node,
          now);
      refreshStatus(t);
      if (!result.equals("pass")) return id;
    } else {
      require(action.equals(decision ? "approve" : "complete"), "当前任务不可执行该动作");
      event(t, actor, prefix + (decision ? "通过" : "完成") + " · " + note, node, now);
    }
    tasks.complete(task.getId());
    // The nested command has not flushed SQL yet. Confirm completion against
    // committed engine history when projecting the next snapshot.
    t.put("lastCompletion", now.toString());
    return id;
  }

  static void refreshStatus(ObjectNode t) {
    var stages = t.path("checks").findValuesAsText("stage");
    t.put(
        "status",
        stages.contains("unknown")
            ? "待核实"
            : stages.contains("fail") || stages.contains("attention")
                ? "待处置"
                : stages.contains("retry") ? "复检中" : "处理中");
  }

  private void seed() throws Exception {
    if (read().path("ready").asBoolean()) return;
    for (var d : Templates.all()) {
      var s = read();
      if (s.path("services").findValuesAsText("key").contains(str(d, "key"))) continue;
      var b = obj().put("revision", s.path("revision").asInt()).put("key", str(d, "key"));
      b.set("draft", d);
      write("publish", b);
    }
    String[] subjects = {
      "支付链路延迟突增",
      "订单库磁盘健康预警",
      "网关超时复盘",
      "缓存连接池参数调整",
      "商城灰度发布",
      "缓存服务频繁驱逐",
      "归档节点硬盘更换",
      "网关错误率抖动",
      "订单服务扩容变更",
      "支付服务补丁发布",
      "备份吞吐下降",
      "订单库备用盘更换"
    };
    engine
        .getManagementService()
        .executeCommand(
            ctx -> {
              var c = ctx.getDbSqlSession().getSqlSession().getConnection();
              try {
                var s = read(c);
                for (int i = subjects.length - 1; i >= 0; i--) {
                  var svc = s.path("services").get(i % 5 == 0 ? 1 : i % 5 == 1 ? 0 : i % 5);
                  var d = svc.path("draft");
                  String asset = assets.get(new int[] {4, 0, 1, 2, 3, 2, 5, 1, 0, 4, 5, 0}[i]);
                  var b =
                      obj()
                          .put("key", str(svc, "key"))
                          .put("version", 1)
                          .put("actor", people.get((i + 1) % 4))
                          .put("asset", asset)
                          .put("priority", priorities.get(i % 4))
                          .put("title", subjects[i])
                          .put("risk", i == 3);
                  b.putObject("values")
                      .put(
                          str(d.path("fields").get(0), "key"),
                          switch (str(d, "type")) {
                            case "请求" -> "BAY-0" + (i + 1);
                            case "变更" -> "恢复变更前配置并验证延迟";
                            case "发布" -> "v3.8." + i;
                            case "问题" -> "流量高峰连接数增加";
                            default -> "核心交易链路，部分请求响应缓慢";
                          });
                  var now = Instant.now();
                  b.put("start", now.plusSeconds(86400).toString())
                      .put("end", now.plusSeconds(90000).toString());
                  create(s, b, now.minusSeconds((long) (i * i + 2) * 60));
                }
                store(c, s.put("ready", true));
                return null;
              } catch (Exception e) {
                throw new IllegalStateException(e);
              }
            });
    // Walk a selection of the seeded tickets using real transitions, just like the UI.
    for (int i : new int[] {6, 7, 9, 10, 11}) {
      String id = str(state().path("tickets").get(i), "id");
      for (String action :
          switch (i) {
            case 6 -> List.of("complete", "attention");
            case 7 -> List.of("complete", "complete", "approve");
            case 9 -> List.of("complete");
            case 10 -> List.of("complete", "complete", "pass");
            default -> List.of("complete", "unknown");
          }) {
        var state = state();
        var current = find(state.path("tickets"), "id", id).path("tasks").get(0);
        write(
            "act",
            obj()
                .put("revision", state.path("revision").asInt())
                .put("actor", str(current, "owner"))
                .put("task", str(current, "id"))
                .put(
                    "note",
                    switch (action) {
                      case "attention" -> "仍有坏块，等待现场处置";
                      case "unknown" -> "作业回执超时，请核对原记录";
                      case "approve", "pass" -> "复核指标已恢复";
                      default -> "已完成本节点操作并移交";
                    })
                .put("attempt", 1)
                .put("id", id)
                .put("action", action));
      }
    }
  }
}
