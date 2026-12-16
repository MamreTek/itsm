package desk;

import java.io.StringReader;
import java.util.*;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.*;
import org.xml.sax.InputSource;

/**
 * The imported document is never passed to Activiti. Compile the limited profile from validated
 * identifiers and fixed expressions. Diagram interchange stays in the editor.
 */
final class Model {
  static final String NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";
  static final String OPS = "urn:mamre:itsm";
  static final Set<String> TYPES =
      Set.of("startEvent", "endEvent", "userTask", "exclusiveGateway", "parallelGateway");
  static final Set<String> ROLES = Set.of("林晨", "周宁", "陈澈", "苏敏", "申请人");
  static final Set<String> KINDS = Set.of("work", "approval", "job", "accept", "script");
  static final Set<String> CONDITIONS = Set.of("${urgent}", "${production}", "${highRisk}");

  record Step(
      String id,
      String type,
      String label,
      String kind,
      String owner,
      String input,
      String scriptId,
      String scriptVersion,
      String fallback) {}

  record Edge(String id, String from, String to, String test) {}

  final Map<String, Step> steps = new LinkedHashMap<>();
  final List<Edge> edges = new ArrayList<>();
  final Set<String> ids = new HashSet<>();

  static void require(boolean ok, String msg) {
    if (!ok) throw new IllegalArgumentException(msg);
  }

  static String escape(String value) {
    return value
        .replace("&", "&amp;")
        .replace("\"", "&quot;")
        .replace("<", "&lt;")
        .replace(">", "&gt;");
  }

  static List<Element> children(Element element) {
    var result = new ArrayList<Element>();
    for (Node n = element.getFirstChild(); n != null; n = n.getNextSibling())
      if (n instanceof Element e) result.add(e);
    return result;
  }

  String id(Element e) {
    var key = e.getAttribute("id");
    require(key.matches("[A-Za-z_][A-Za-z0-9_.-]{0,85}") && ids.add(key), "节点或连线 ID 非法或重复：" + key);
    return key;
  }

  Model(String xml) {
    require(xml.length() <= 300000 && !xml.isBlank(), "流程文件为空或超过 300 KB");
    Element root;
    try {
      var factory = DocumentBuilderFactory.newInstance();
      factory.setNamespaceAware(true);
      factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
      factory.setAttribute(javax.xml.XMLConstants.ACCESS_EXTERNAL_DTD, "");
      factory.setAttribute(javax.xml.XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
      root =
          factory
              .newDocumentBuilder()
              .parse(new InputSource(new StringReader(xml)))
              .getDocumentElement();
    } catch (Exception e) {
      throw new IllegalArgumentException("请使用有效的 BPMN XML，禁止 DTD");
    }
    require(
        NS.equals(root.getNamespaceURI()) && "definitions".equals(root.getLocalName()),
        "不是 BPMN 2.0 模型");
    var processes = children(root).stream().filter(e -> NS.equals(e.getNamespaceURI())).toList();
    require(
        processes.size() == 1 && processes.getFirst().getLocalName().equals("process"), "只支持单个流程");
    var process = processes.getFirst();
    checkAttributes(process);
    for (Element e : children(process)) {
      String type = e.getLocalName(), key = id(e);
      require(NS.equals(e.getNamespaceURI()), "不支持的扩展元素");
      checkAttributes(e);
      if (type.equals("sequenceFlow")) {
        var expr = children(e);
        require(
            expr.isEmpty()
                || (expr.size() == 1
                    && "conditionExpression".equals(expr.getFirst().getLocalName())
                    && children(expr.getFirst()).isEmpty()
                    && !expr.getFirst().hasAttribute("language")),
            "仅支持预设条件");
        String test = expr.isEmpty() ? "" : expr.getFirst().getTextContent().trim();
        require(test.isEmpty() || CONDITIONS.contains(test), "仅允许预设条件：紧急、生产环境或高风险");
        edges.add(new Edge(key, e.getAttribute("sourceRef"), e.getAttribute("targetRef"), test));
      } else {
        require(TYPES.contains(type), "暂不支持 " + type + "，请选用用户任务、开始/结束或受支持的网关");
        for (var c : children(e))
          require(
              Set.of("incoming", "outgoing").contains(c.getLocalName()) && children(c).isEmpty(),
              "不支持内联脚本、监听器或其他扩展行为");
        String label = e.getAttribute("name").trim(),
            kind = e.getAttributeNS(OPS, "kind"),
            owner = e.getAttributeNS(OPS, "owner");
        require(!label.contains("${") && !label.contains("#{"), "名称不能包含表达式");
        if (!type.equals("userTask") || !kind.equals("script"))
          require(
              !kind.equals("script")
                  && !e.hasAttributeNS(OPS, "scriptId")
                  && !e.hasAttributeNS(OPS, "scriptVersion"),
              "脚本引用仅限脚本执行任务");
        if (type.equals("userTask")) {
          require(!label.isBlank() && label.length() <= 60, "请为任务 " + key + " 填写名称");
          require(KINDS.contains(kind) && ROLES.contains(owner), label + " 需设置任务类型和办理人");
        }
        steps.put(
            key,
            new Step(
                key,
                type,
                label,
                kind,
                owner,
                e.getAttributeNS(OPS, "input"),
                e.getAttributeNS(OPS, "scriptId"),
                e.getAttributeNS(OPS, "scriptVersion"),
                e.getAttribute("default")));
      }
    }
    validate();
  }

  static void checkAttributes(Element e) {
    var attrs = e.getAttributes();
    for (int i = 0; i < attrs.getLength(); i++) {
      Node a = attrs.item(i);
      String ns = a.getNamespaceURI();
      if (ns == null)
        require(
            Set.of(
                    "id",
                    "name",
                    "isExecutable",
                    "sourceRef",
                    "targetRef",
                    "default",
                    "gatewayDirection",
                    "isClosed",
                    "processType")
                .contains(a.getNodeName()),
            "不支持属性 " + a.getNodeName());
      else
        require(
            (ns.equals(OPS)
                    && Set.of("kind", "owner", "input", "scriptId", "scriptVersion")
                        .contains(a.getLocalName()))
                || ns.equals("http://www.w3.org/2000/xmlns/")
                || ns.contains("/biocolor/")
                || ns.equals("http://www.omg.org/spec/BPMN/non-normative/color/1.0"),
            "禁止外部扩展：" + a.getNodeName());
    }
  }

  List<Edge> out(String id) {
    return edges.stream().filter(e -> e.from.equals(id)).toList();
  }

  void validate() {
    require(steps.size() <= 60 && edges.size() <= 100, "最多 60 节点、100 连线");
    var starts = steps.values().stream().filter(s -> s.type.equals("startEvent")).toList();
    require(
        starts.size() == 1 && steps.values().stream().anyMatch(s -> s.type.equals("userTask")),
        "需一个开始和至少一个用户任务");
    for (var e : edges)
      require(steps.containsKey(e.from) && steps.containsKey(e.to), "连线端点缺失：" + e.id);
    for (var s : steps.values()) {
      var outs = out(s.id);
      long in = edges.stream().filter(e -> e.to.equals(s.id)).count();
      require(s.type.equals("startEvent") ? in == 0 : in > 0, "请检查入口：" + s.id);
      if (s.type.equals("exclusiveGateway") && outs.size() > 1) {
        require(
            outs.size() == 2
                && outs.stream().anyMatch(e -> e.id.equals(s.fallback) && e.test.isEmpty())
                && outs.stream().filter(e -> !e.test.isEmpty()).count() == 1,
            "排他网关需两条出线，一条预设条件和一条默认路径");
      } else {
        require(
            outs.stream().allMatch(e -> e.test.isEmpty()) && s.fallback.isBlank(), "条件与默认路径仅限排他分支");
        if (s.type.equals("parallelGateway"))
          require((in == 1 && outs.size() >= 2) || (in >= 2 && outs.size() == 1), "请分开配置并行分支和汇聚");
        else require(outs.size() == (s.type.equals("endEvent") ? 0 : 1), "出口数量错误：" + s.id);
      }
    }
    Set<String> visited = new HashSet<>();
    walk(starts.getFirst().id, new HashSet<>(), visited);
    // No route may end at intake without creating an actionable task.
    var queue = new ArrayDeque<String>();
    var seen = new HashSet<String>();
    queue.add(starts.getFirst().id);
    while (!queue.isEmpty()) {
      var key = queue.remove();
      if (!seen.add(key)) continue;
      var step = steps.get(key);
      require(!step.type.equals("endEvent"), "每条路径至少需要一个用户任务");
      if (!step.type.equals("userTask")) for (var e : out(key)) queue.add(e.to);
    }
    require(visited.size() == steps.size(), "有不可达的节点");
    // Only structured, linear parallel branches. A missing join can strand an engine instance.
    Map<String, String> pairs = new HashMap<>();
    for (var s : steps.values())
      if (s.type.equals("parallelGateway") && out(s.id).size() > 1) {
        Set<String> joins = new HashSet<>();
        for (var e : out(s.id)) {
          Step p = steps.get(e.to);
          require(p.type.equals("userTask"), "每条并行分支至少需要一个任务");
          while (p.type.equals("userTask")) {
            String key = p.id;
            require(edges.stream().filter(f -> f.to.equals(key)).count() == 1, "并行分支需独立办理");
            p = steps.get(out(p.id).getFirst().to);
          }
          require(p.type.equals("parallelGateway") && out(p.id).size() == 1, "并行任务须回到汇聚网关");
          joins.add(p.id);
        }
        require(joins.size() == 1, "并行路径需汇聚至同一网关");
        var join = joins.iterator().next();
        require(
            edges.stream().filter(e -> e.to.equals(join)).count() == out(s.id).size(),
            "并行汇聚入口数量不符");
        pairs.put(join, s.id);
      }
    for (var s : steps.values())
      if (s.type.equals("parallelGateway") && out(s.id).size() == 1)
        require(pairs.containsKey(s.id), "存在未配对的汇聚网关");
  }

  void walk(String id, Set<String> stack, Set<String> visited) {
    require(!stack.contains(id), "不支持循环路径");
    if (!visited.add(id)) return;
    stack.add(id);
    for (var e : out(id)) walk(e.to, stack, visited);
    stack.remove(id);
  }

  String executable(String key) {
    var b =
        new StringBuilder(
            "<definitions xmlns=\""
                + NS
                + "\" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\""
                + " xmlns:activiti=\"http://activiti.org/bpmn\" targetNamespace=\""
                + OPS
                + "\"><process id=\""
                + key
                + "\" isExecutable=\"true\">");
    for (var s : steps.values()) {
      b.append("<" + s.type + " id=\"" + s.id + "\" name=\"" + escape(s.label) + "\"");
      if (s.type.equals("userTask"))
        b.append(
            " activiti:assignee=\"" + (s.owner.equals("申请人") ? "${requester}" : s.owner) + "\"");
      if (!s.fallback.isBlank()) b.append(" default=\"" + escape(s.fallback) + "\"");
      b.append("/>");
    }
    for (var e : edges) {
      b.append(
          "<sequenceFlow id=\""
              + e.id
              + "\" sourceRef=\""
              + e.from
              + "\" targetRef=\""
              + e.to
              + "\">");
      if (!e.test.isEmpty())
        b.append(
            "<conditionExpression xsi:type=\"tFormalExpression\">"
                + e.test
                + "</conditionExpression>");
      b.append("</sequenceFlow>");
    }
    return b.append("</process></definitions>").toString();
  }
}
