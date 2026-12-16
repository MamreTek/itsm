package desk;

import static desk.Desk.*;

import com.fasterxml.jackson.databind.node.*;
import java.util.*;

final class Templates {
  record Point(
      String id, String type, String title, int x, int y, String owner, String kind, String input) {
    int w() {
      return type.equals("userTask") ? 116 : type.endsWith("Event") ? 36 : 50;
    }

    int h() {
      return type.equals("userTask") ? 72 : w();
    }
  }

  record Link(String from, String to, String expr) {}

  final Map<String, Point> points = new LinkedHashMap<>();
  final List<Link> links = new ArrayList<>();

  void add(String id, String type, int x, int y) {
    points.put(id, new Point(id, type, "", x, y, "", "", ""));
  }

  void task(String id, String label, int x, int y, String owner, String kind, String input) {
    points.put(id, new Point(id, "userTask", label, x, y, owner, kind, input));
  }

  void chain(String... ids) {
    for (int i = 1; i < ids.length; i++) links.add(new Link(ids[i - 1], ids[i], ""));
  }

  String diagram() {
    StringBuilder xml = new StringBuilder(), di = new StringBuilder();
    xml.append(
        """
        <bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:ops="urn:mamre:itsm"
        xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
        xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
        targetNamespace="urn:mamre:itsm"><bpmn:process id="Operation" isExecutable="true">
        """);
    for (var p : points.values()) {
      xml.append("<bpmn:" + p.type + " id=\"" + p.id + "\" name=\"" + p.title + "\"");
      if (!p.kind.isBlank())
        xml.append(
            " ops:owner=\""
                + p.owner
                + "\" ops:kind=\""
                + p.kind
                + "\" ops:input=\""
                + p.input
                + "\"");
      if (p.kind.equals("script"))
        xml.append(" ops:scriptId=\"" + p.id + "\" ops:scriptVersion=\"1\"");
      if (p.type.equals("exclusiveGateway")) xml.append(" default=\"route_normal\"");
      xml.append("/>");
      di.append(
          "<bpmndi:BPMNShape id=\"shape_"
              + p.id
              + "\" bpmnElement=\""
              + p.id
              + "\"><dc:Bounds x=\""
              + (p.x - p.w() / 2)
              + "\" y=\""
              + (p.y - p.h() / 2)
              + "\" width=\""
              + p.w()
              + "\" height=\""
              + p.h()
              + "\"/></bpmndi:BPMNShape>");
    }
    for (var l : links) {
      Point a = points.get(l.from), b = points.get(l.to);
      String id = a.id + "_" + b.id;
      xml.append(
          "<bpmn:sequenceFlow id=\""
              + id
              + "\" sourceRef=\""
              + a.id
              + "\" targetRef=\""
              + b.id
              + "\"");
      if (!l.expr.isEmpty())
        xml.append(
            " name=\""
                + (l.expr.contains("urgent") ? "紧急" : "高风险")
                + "\">"
                + "<bpmn:conditionExpression xsi:type=\"bpmn:tFormalExpression\">"
                + l.expr
                + "</bpmn:conditionExpression></bpmn:sequenceFlow>");
      else xml.append("/>");
      di.append("<bpmndi:BPMNEdge id=\"di_" + id + "\" bpmnElement=\"" + id + "\">");
      int start = a.x + a.w() / 2, end = b.x - b.w() / 2;
      if (a.y == b.y) di.append(pt(start, a.y) + pt(end, b.y));
      else if (a.type.endsWith("Gateway"))
        di.append(pt(a.x, a.y + Integer.signum(b.y - a.y) * 25) + pt(a.x, b.y) + pt(end, b.y));
      else if (b.type.endsWith("Gateway"))
        di.append(pt(start, a.y) + pt(b.x, a.y) + pt(b.x, b.y + Integer.signum(a.y - b.y) * 25));
      else
        di.append(
            pt(start, a.y)
                + pt((start + end) / 2, a.y)
                + pt((start + end) / 2, b.y)
                + pt(end, b.y));
      di.append("</bpmndi:BPMNEdge>");
    }
    return xml
        + "</bpmn:process><bpmndi:BPMNDiagram id=\"view\"><bpmndi:BPMNPlane id=\"plane\""
        + " bpmnElement=\"Operation\">"
        + di
        + "</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>";
  }

  String pt(int x, int y) {
    return "<di:waypoint x=\"" + x + "\" y=\"" + y + "\"/>";
  }

  static ObjectNode template(
      String code, String name, String type, String desc, String field, String label) {
    var t = new Templates();
    t.add("start", "startEvent", 54, 170);
    if (code.equals("inspect_host")) {
      t.task("check_mount", "检查挂载点", 190, 170, "林晨", "script", field);
      t.task("report_capacity", "生成巡检摘要", 380, 170, "林晨", "script", field);
      t.task("accept", "确认巡检结果", 570, 170, "申请人", "accept", "");
      t.add("finish", "endEvent", 720, 170);
      t.chain("start", "check_mount", "report_capacity", "accept", "finish");
    } else if (code.equals("release")) {
      t.add("fork", "parallelGateway", 145, 170);
      t.task("ops", "回退方案核对", 285, 100, "林晨", "work", "");
      t.task("qa", "测试验证", 285, 240, "陈澈", "work", "");
      t.add("join", "parallelGateway", 425, 170);
      t.task("deploy", "发布并观察", 565, 170, "周宁", "work", "");
      t.task("accept", "业务验收", 730, 170, "申请人", "accept", "");
      t.add("finish", "endEvent", 860, 170);
      t.chain("start", "fork", "ops", "join", "deploy", "accept", "finish");
      t.chain("fork", "qa", "join");
    } else if (code.equals("incident") || code.equals("change")) {
      boolean inc = code.equals("incident");
      t.add("route", "exclusiveGateway", 140, 170);
      t.task("risk", inc ? "应急响应" : "高风险审批", 295, 72, "苏敏", inc ? "work" : "approval", "");
      t.task("normal", inc ? "一线诊断" : "变更评审", 295, 256, "林晨", inc ? "work" : "approval", "");
      t.task("handle", inc ? "恢复服务" : "实施变更", 510, 170, "周宁", "work", "");
      t.task("check", inc ? "健康复核" : "变更复检", 675, 170, "陈澈", "job", field);
      t.add("finish", "endEvent", 810, 170);
      t.chain("start", "route", "normal", "handle", "check", "finish");
      t.links.add(new Link("route", "risk", inc ? "${urgent}" : "${highRisk}"));
      t.chain("risk", "handle");
    } else {
      boolean disk = code.equals("disk");
      t.task("handle", disk ? "人工换盘" : "根因分析", 195, 170, "林晨", "work", "");
      t.task(
          "review",
          disk ? "盘位复检" : "制定改进措施",
          385,
          170,
          "周宁",
          disk ? "job" : "work",
          disk ? field : "");
      t.task("accept", disk ? "申请人验收" : "复盘验收", 575, 170, disk ? "申请人" : "苏敏", "accept", "");
      t.add("finish", "endEvent", 720, 170);
      t.chain("start", "handle", "review", "accept", "finish");
    }
    var data =
        obj()
            .put("key", code)
            .put("name", name)
            .put("type", type)
            .put("description", desc)
            .put("xml", t.diagram());
    data.putArray("fields")
        .addObject()
        .put("key", field)
        .put("label", label)
        .put("required", true)
        .put("kind", "text")
        .put("options", "");
    return data;
  }

  static List<ObjectNode> all() {
    return List.of(
        template("disk", "服务器换盘", "请求", "指定原盘位，人工更换后复检并由申请人验收。", "bay", "原盘位"),
        template("incident", "生产故障恢复", "事件", "按优先级分流，恢复后执行健康检查。", "impact", "影响范围"),
        template("problem", "重复故障复盘", "问题", "关联历史故障，分析根因并验证改进措施。", "symptom", "复现条件"),
        template("change", "生产配置变更", "变更", "检查维护窗口与资源冲突，按风险审批。", "rollback", "回退预案"),
        template("release", "应用版本发布", "发布", "并行核对回退方案和测试结论，再发布验收。", "version", "目标版本"));
  }
}
