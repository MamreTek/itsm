package desk;

import static desk.Desk.*;
import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.file.Path;
import java.time.Instant;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

class DeskTest {
  @TempDir Path dir;
  Desk desk;
  String db;

  @BeforeEach
  void open() throws Exception {
    db = "jdbc:h2:file:" + dir.resolve("desk") + ";DB_CLOSE_ON_EXIT=FALSE";
    desk = new Desk(db);
  }

  @AfterEach
  void close() {
    desk.close();
  }

  String send(String cmd, ObjectNode body) {
    return desk.write(cmd, body.put("revision", desk.state().path("revision").asInt()));
  }

  ObjectNode ticket(String id) {
    return find(desk.state().get("tickets"), "id", id);
  }

  ObjectNode first(String key) {
    return find(desk.state().get("tickets"), "key", key);
  }

  JsonNode task(String id) {
    return ticket(id).path("tasks").get(0);
  }

  void act(String id, String action, int attempt) {
    var task = task(id);
    send(
        "act",
        obj()
            .put("id", id)
            .put("task", str(task, "id"))
            .put("actor", str(task, "owner"))
            .put("action", action)
            .put("note", "checked")
            .put("attempt", attempt)
            .put("to", "苏敏"));
  }

  @Test
  void parallelRequiresBothBranchesAcrossRestart() throws Exception {
    var t = first("release");
    var id = str(t, "id");
    assertEquals(
        2,
        desk.engine
            .getTaskService()
            .createTaskQuery()
            .processInstanceId(str(t, "instance"))
            .count());
    act(id, "complete", 1);
    assertEquals(1, ticket(id).path("tasks").size());
    assertNotEquals("deploy", str(task(id), "node"));
    desk.close();
    desk = new Desk(db);
    act(id, "complete", 1);
    assertEquals("deploy", str(task(id), "node"));
    act(id, "complete", 1);
    assertEquals("accept", str(task(id), "kind"));
    act(id, "approve", 1);
    assertEquals("已交付", str(ticket(id), "status"));
    assertEquals(
        0,
        desk.engine
            .getRuntimeService()
            .createProcessInstanceQuery()
            .processInstanceId(str(t, "instance"))
            .count());
  }

  @Test
  void unknownFindingsAndStaleAttempts() {
    String id = str(first("disk"), "id");
    act(id, "claim", 1);
    act(id, "transfer", 1);
    assertEquals("苏敏", str(task(id), "owner"));
    act(id, "remind", 1);
    act(id, "complete", 1);
    act(id, "unknown", 1);
    var before = ticket(id);
    assertThrows(Conflict.class, () -> act(id, "retry", 1));
    assertEquals(before, ticket(id));
    act(id, "confirmAttention", 1);
    assertEquals("job", str(task(id), "kind"));
    act(id, "retry", 1);
    assertThrows(Conflict.class, () -> act(id, "pass", 1));
    act(id, "pass", 2);
    assertEquals("accept", str(task(id), "kind"));
    act(id, "reject", 1);
    assertEquals("已拒绝", str(ticket(id), "status"));
    assertFalse(ticket(id).path("events").toString().contains("已交付"));
  }

  String inspection() {
    var b = input("inspect_host");
    b.putObject("values").put("mount", "/data/$1");
    return send("create", b);
  }

  void runScript(String id, String result, int attempt) {
    var task = task(id);
    send(
        "act",
        obj()
            .put("id", id)
            .put("task", str(task, "id"))
            .put("actor", str(task, "owner"))
            .put("action", "runScript")
            .put("attempt", attempt)
            .put("result", result)
            .put("note", "script test"));
  }

  @Test
  void scriptsStayPinnedAcrossRestartAndArchive() throws Exception {
    String id = inspection();
    var draft = (ObjectNode) find(desk.state().path("scripts"), "id", "check_mount").path("draft");
    draft.put("output", "v2 only");
    var b = obj().put("id", "check_mount");
    b.set("draft", draft);
    send("script-publish", b);
    send("script-archive", obj().put("id", "check_mount").put("archived", true));
    assertThrows(Conflict.class, () -> send("script-save", b));
    var service = find(desk.state().path("services"), "key", "inspect_host");
    assertThrows(
        IllegalArgumentException.class, () -> validate(desk.state(), service.path("draft")));
    assertEquals("1", str(task(id), "scriptVersion"));
    runScript(id, "unknown", 1);
    assertThrows(Conflict.class, () -> runScript(id, "pass", 2));
    assertThrows(Conflict.class, () -> act(id, "stop", 1));
    desk.close();
    desk = new Desk(db);
    act(id, "confirmFail", 1);
    assertThrows(Conflict.class, () -> runScript(id, "pass", 1));
    runScript(id, "pass", 2);
    assertEquals("report_capacity", str(task(id), "scriptId"));
    runScript(id, "pass", 1);
    assertEquals("accept", str(task(id), "kind"));
    act(id, "approve", 1);
    var runs = ticket(id).path("scriptRuns");
    assertEquals(3, runs.size());
    assertEquals("林晨", str(runs.get(0), "resolvedBy"));
    assertEquals(1, runs.get(0).path("exitCode").asInt());
    assertEquals("Shell", str(runs.get(1), "language"));
    assertTrue(str(runs.get(1), "stdout").contains("db-order-01  /data/$1"));
    assertEquals("Python 3", str(runs.get(2), "language"));
    assertEquals("已交付", str(ticket(id), "status"));
    assertEquals("check_mount", str(task(inspection()), "scriptId"));
  }

  @Test
  void rejectInvalidScriptDefinitionsAndMappings() {
    var s = desk.state();
    var d = (ObjectNode) find(s.path("services"), "key", "inspect_host").path("draft");
    var xml = str(d, "xml");
    for (String invalid :
        java.util.List.of(
            xml.replace("scriptVersion=\"1\"", "scriptVersion=\"9\""),
            xml.replace("ops:scriptId=\"check_mount\"", ""),
            xml.replace("ops:input=\"mount\"", ""),
            xml.replace("ops:kind=\"script\"", "ops:kind=\"work\""),
            xml.replace("userTask", "scriptTask"))) {
      assertNotEquals(xml, invalid);
      assertThrows(
          IllegalArgumentException.class, () -> validate(s, d.deepCopy().put("xml", invalid)));
    }
    var b = obj();
    var draft =
        b.putObject("draft")
            .put("name", "脚本")
            .put("source", "")
            .put("language", "Ruby")
            .put("needsInput", false);
    assertThrows(IllegalArgumentException.class, () -> send("script-save", b));
    draft.put("language", "Python 3");
    String id = send("script-save", b);
    b.put("id", id);
    assertThrows(IllegalArgumentException.class, () -> send("script-publish", b));
    draft.put("source", "  print(42)\n");
    send("script-publish", b);
    var v = find(desk.state().path("scripts"), "id", id).path("versions").get(0);
    assertEquals("  print(42)\n", v.path("source").textValue());
    assertThrows(
        IllegalArgumentException.class,
        () ->
            validate(
                desk.state(),
                d.deepCopy()
                    .put(
                        "xml",
                        xml.replace("scriptId=\"check_mount\"", "scriptId=\"" + id + "\""))));
  }

  @Test
  void scriptFailureLimitAndStop() {
    var id = inspection();
    assertThrows(IllegalArgumentException.class, () -> act(id, "complete", 1));
    for (int i = 1; i <= 5; i++) runScript(id, "fail", i);
    assertThrows(Conflict.class, () -> runScript(id, "pass", 6));
    act(id, "stop", 5);
    assertEquals(5, ticket(id).path("scriptRuns").size());
    assertEquals("未交付", str(ticket(id), "status"));
  }

  ObjectNode input(String key) {
    return obj()
        .put("key", key)
        .put("actor", "陈澈")
        .put("priority", "P1")
        .put("version", 1)
        .put("asset", "db-order-01")
        .put("title", "O'Brien <b>test</b>");
  }

  @Test
  void conflictingWindowAndApproval() {
    var b =
        input("change")
            .put("start", Instant.now().plusSeconds(3000).toString())
            .put("end", Instant.now().plusSeconds(6000).toString())
            .put("risk", true);
    b.putObject("values").put("rollback", "原配置");
    String id = send("create", b);
    assertEquals("risk", str(task(id), "node"));
    assertThrows(Conflict.class, () -> send("create", b));
    act(id, "reject", 1);
    assertEquals("normal", str(task(send("create", b.put("risk", false))), "node"));
  }

  @Test
  void syntheticAlertDedupAndStaleRevision() {
    var b = input("incident").put("alert", "ALT-350");
    b.putObject("values").put("impact", "交易响应慢");
    String id = send("create", b);
    assertEquals("risk", str(task(id), "node"));
    assertThrows(Conflict.class, () -> desk.write("create", b));
    assertThrows(Conflict.class, () -> send("create", b));
    assertEquals(id, str(desk.state().path("alerts").get(0), "ticket"));
    assertEquals("O'Brien <b>test</b>", str(ticket(id), "title"));
    act(id, "complete", 1);
    act(id, "complete", 1);
    act(id, "pass", 1);
    assertEquals("已交付", str(ticket(id), "status"));
  }

  @Test
  void versionsAndSlaAreFrozen() {
    var old = first("disk");
    var d = Templates.all().getFirst();
    d.put("xml", str(d, "xml").replace("人工换盘", "核实盘位"));
    var b = obj().put("key", "disk");
    b.set("draft", d);
    send("publish", b);
    send("bind", obj().put("key", "disk").put("version", 2));
    send("sla", obj().put("priority", "P1").put("response", 3).put("resolve", 18));
    var create = input("disk");
    create.putObject("values").put("bay", "BAY-07");
    assertThrows(Conflict.class, () -> send("create", create));
    var t = ticket(send("create", create.put("version", 2)));
    assertEquals("核实盘位", str(task(str(t, "id")), "name"));
    assertEquals(Instant.parse(str(t, "created")).plusSeconds(1080), Instant.parse(str(t, "due")));
    assertEquals(old, ticket(str(old, "id")));
  }

  @Test
  void exceptionalEndOnlyAfterConfirmedResult() {
    String id = str(first("disk"), "id");
    act(id, "complete", 1);
    act(id, "unknown", 1);
    assertThrows(Conflict.class, () -> act(id, "stop", 1));
    act(id, "confirmFail", 1);
    act(id, "stop", 1);
    assertEquals("未交付", str(ticket(id), "status"));
    assertEquals(0, ticket(id).path("tasks").size());
  }

  @Test
  void ownerAndOldTaskGuard() {
    var t = first("problem");
    String id = str(t, "id");
    var before = task(id);
    var current =
        desk.engine.getTaskService().createTaskQuery().taskId(str(before, "id")).singleResult();
    assertEquals("林晨", current.getAssignee());
    act(id, "complete", 1);
    assertThrows(
        Conflict.class,
        () ->
            send(
                "act",
                obj()
                    .put("actor", "林晨")
                    .put("note", "duplicate")
                    .put("id", id)
                    .put("action", "complete")
                    .put("task", str(before, "id"))));
    assertEquals("review", str(task(id), "node"));
  }

  @Test
  void invalidProfileAndMissingRequiredField() {
    var d = Templates.all().get(1);
    String xml = str(d, "xml");
    assertThrows(IllegalArgumentException.class, () -> new Model(xml.replace("urgent", "other")));
    assertThrows(IllegalArgumentException.class, () -> new Model(xml.replace("应急响应", "${field}")));
    assertThrows(
        IllegalArgumentException.class, () -> new Model(xml.replace("userTask", "scriptTask")));
    assertThrows(
        IllegalArgumentException.class,
        () -> new Model(xml.replace("targetRef=\"finish\"", "targetRef=\"handle\"")));
    assertThrows(
        IllegalArgumentException.class,
        () -> new Model(xml.replace("targetRef=\"finish\"", "targetRef=\"missing\"")));
    var b = input("disk");
    b.putObject("values").put("bay", "  ");
    assertThrows(IllegalArgumentException.class, () -> send("create", b));
    assertEquals(12, desk.state().path("tickets").size());
  }
}
