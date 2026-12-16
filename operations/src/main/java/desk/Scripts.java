package desk;

import static desk.Desk.*;
import static desk.Model.require;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/** Source is inert text. Only version metadata and synthetic output are used at runtime. */
final class Scripts {
  private static final Pattern TOKEN = Pattern.compile("\\{\\{(TARGET|INPUT)}}");

  static void initialize(ObjectNode state) {
    state.putArray("scripts");
    seed(
        state,
        "check_mount",
        "挂载点容量检查",
        "Shell",
        "#!/bin/sh\nset -eu\ndf -Pk \"$INPUT\"\n",
        "查询挂载点容量，INPUT 为挂载路径。",
        "{{TARGET}}  {{INPUT}}  使用率 62%  可用 38 GiB");
    seed(
        state,
        "report_capacity",
        "容量巡检摘要",
        "Python 3",
        "import json\n"
            + "import os\n\n"
            + "print(json.dumps({'host': os.environ['TARGET'], 'mount': os.environ['INPUT']}))\n",
        "汇总指定主机和挂载点信息。",
        "目标 {{TARGET}} · 挂载点 {{INPUT}} · 容量巡检完成");
  }

  static void seed(
      ObjectNode s,
      String id,
      String name,
      String language,
      String source,
      String description,
      String output) {
    var item = s.withArray("scripts").addObject().put("id", id).put("archived", false);
    item.putArray("versions");
    var draft =
        obj()
            .put("name", name)
            .put("language", language)
            .put("source", source)
            .put("description", description)
            .put("output", output)
            .put("needsInput", true);
    save(item, draft, true);
  }

  static String command(ObjectNode s, ObjectNode body, String command) {
    String id = str(body, "id");
    ObjectNode item;
    if (id.isBlank()) {
      require(!command.equals("script-archive"), "请选择脚本");
      id = "script_" + UUID.randomUUID().toString().replace("-", "");
      item = s.withArray("scripts").addObject().put("id", id).put("archived", false);
      item.putArray("versions");
    } else item = find(s.path("scripts"), "id", id);
    if (command.equals("script-archive")) {
      require(body.path("archived").isBoolean(), "归档状态无效");
      item.put("archived", body.path("archived").asBoolean());
    } else {
      check(!item.path("archived").asBoolean(), "请先恢复已归档脚本");
      save(item, body.path("draft"), command.equals("script-publish"));
    }
    return id;
  }

  static void save(ObjectNode item, JsonNode input, boolean publish) {
    String name = text(input, "name", 60), language = text(input, "language", 10);
    require(Set.of("Shell", "Python 3").contains(language), "仅支持 Shell 和 Python 3");
    require(
        input.path("source").isTextual() && input.path("needsInput").isBoolean(), "请检查脚本内容和参数声明");
    String source = input.path("source").textValue(), output = str(input, "output");
    require(source.length() <= 64000 && !source.contains("\0"), "脚本最多 64000 字符，不允许空字符");
    require(!publish || !source.isBlank(), "发布前请填写脚本内容");
    require(output.length() <= 1000 && str(input, "description").length() <= 300, "说明或模拟输出过长");
    boolean needs = input.path("needsInput").asBoolean();
    require(!publish || needs || !output.contains("{{INPUT}}"), "模拟输出引用了未启用的 INPUT");
    var draft =
        obj()
            .put("name", name)
            .put("language", language)
            .put("source", source)
            .put("description", str(input, "description"))
            .put("output", output)
            .put("needsInput", needs);
    item.set("draft", draft);
    item.put("updated", Instant.now().toString());
    if (publish) {
      var versions = item.withArray("versions");
      versions.add(
          draft
              .deepCopy()
              .put("version", versions.size() + 1)
              .put("published", str(item, "updated")));
    }
  }

  static ObjectNode pinned(JsonNode state, Model.Step step, boolean publishing) {
    require(
        step.scriptId().matches("[a-z][a-z0-9_]{1,49}")
            && step.scriptVersion().matches("[1-9][0-9]{0,6}"),
        step.label() + " 请选择已发布的脚本和版本");
    var item = find(state.path("scripts"), "id", step.scriptId());
    require(!publishing || !item.path("archived").asBoolean(), step.label() + " 绑定了已归档脚本");
    int index = Integer.parseInt(step.scriptVersion()) - 1;
    require(index < item.path("versions").size(), step.label() + " 绑定的脚本版本不存在");
    return (ObjectNode) item.path("versions").get(index);
  }

  static void validate(JsonNode state, JsonNode fields, Model.Step step) {
    var v = pinned(state, step, true);
    if (v.path("needsInput").asBoolean()) {
      require(!step.input().isEmpty(), step.label() + " 需要为 INPUT 选择一个必填字段");
      require(
          find(fields, "key", step.input()).path("required").asBoolean(),
          step.label() + " 的 INPUT 必须绑定必填字段");
    } else require(step.input().isEmpty(), step.label() + " 无需 INPUT，请移除多余的字段映射");
  }

  static void record(
      ObjectNode state,
      ObjectNode ticket,
      Model.Step n,
      String actor,
      String taskId,
      String outcome,
      int attempt,
      String note,
      Instant now) {
    var v = pinned(state, n, false);
    String target = str(ticket, "asset"), input = str(ticket.path("values"), n.input());
    var log = ticket.withArray("scriptRuns");
    ObjectNode run;
    if (outcome.startsWith("confirm")) {
      run = find(log, "runId", taskId + "-" + attempt);
      check(str(run, "result").equals("unknown"), "只能核对原始未知记录");
      run.put("resolvedBy", actor).put("resolvedAt", now.toString()).put("resolution", note);
      outcome = outcome.equals("confirmPass") ? "pass" : "fail";
    } else {
      run =
          log.addObject()
              .put("runId", taskId + "-" + attempt)
              .put("node", n.id())
              .put("label", n.label())
              .put("attempt", attempt)
              .put("actor", actor)
              .put("at", now.toString())
              .put("note", note)
              .put("scriptId", n.scriptId())
              .put("version", v.path("version").asInt())
              .put("name", str(v, "name"))
              .put("language", str(v, "language"))
              .put("target", target)
              .put("field", n.input())
              .put("input", input);
    }
    run.put("result", outcome);
    if (outcome.equals("unknown")) return;
    boolean ok = outcome.equals("pass");
    String output =
        TOKEN
            .matcher(str(v, "output"))
            .replaceAll(
                match ->
                    java.util.regex.Matcher.quoteReplacement(
                        match.group(1).equals("TARGET") ? target : input));
    run.put("exitCode", ok ? 0 : 1)
        .put("stdout", ok ? output : "")
        .put("stderr", ok ? "" : "模拟执行失败，请检查输入与目标状态");
  }

  static boolean run(
      ObjectNode s,
      ObjectNode t,
      ObjectNode b,
      Model.Step n,
      String actor,
      String taskId,
      String note,
      Instant now) {
    var job = t.withObject("/checks").withObject("/" + n.id());
    int attempt = job.path("attempt").asInt(0);
    String stage = str(job, "stage"), action = str(b, "action");
    boolean confirming = stage.equals("unknown");
    check(
        b.path("attempt").isInt()
            && b.path("attempt").asInt() == (confirming ? attempt : attempt + 1),
        "执行次数已变化，请刷新");
    if (confirming) {
      check(Set.of("confirmPass", "confirmFail").contains(action), "请先核对原尝试，禁止重复执行");
    } else {
      check(stage.isEmpty() || stage.equals("fail"), "当前状态不允许执行");
      check(attempt < 5, "已达执行上限");
      require(action.equals("runScript"), "当前节点需要模拟执行脚本");
      action = str(b, "result");
      require(Set.of("pass", "fail", "unknown").contains(action), "请选择模拟结果");
      attempt++;
    }
    record(s, t, n, actor, taskId, action, attempt, note, now);
    String result = confirming ? (action.equals("confirmPass") ? "pass" : "fail") : action;
    String summary =
        switch (result) {
          case "pass" -> "执行成功";
          case "fail" -> "执行失败";
          default -> "结果未知";
        };
    job.put("stage", result).put("attempt", attempt).put("summary", summary).put("script", true);
    event(
        t,
        actor,
        n.label()
            + " · 模拟"
            + (confirming ? "核对" : "执行")
            + " #"
            + attempt
            + " · "
            + summary
            + " · "
            + note,
        n.id(),
        now);
    return result.equals("pass");
  }
}
