import { useEffect, useState, useRef } from "react";
import {
  Alert,
  App,
  Button,
  Card,
  Input,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  Tooltip,
} from "antd";
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  DownloadOutlined,
  PlusOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import Modeler from "bpmn-js/lib/Modeler";
import Viewer from "bpmn-js/lib/NavigatedViewer";
import type Modeling from "bpmn-js/lib/features/modeling/Modeling";
import type { Element as Shape } from "bpmn-js/lib/model/Types";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type Canvas from "diagram-js/lib/core/Canvas";
import type CommandStack from "diagram-js/lib/command/CommandStack";
import "bpmn-js/dist/assets/diagram-js.css";
import "bpmn-js/dist/assets/bpmn-js.css";
import "bpmn-js/dist/assets/bpmn-font/css/bpmn-embedded.css";
import {
  date,
  labels,
  options,
  types,
  useDesk,
  type Draft,
  type Service,
  type Ticket,
} from "./api";
import { Type } from "./Queue";

function fit(canvas: Canvas, left = 0) {
  canvas.resized();
  const { inner, outer } = canvas.viewbox();
  const scale = Math.max(
    0.1,
    Math.min(
      1.13,
      (outer.width - left - 48) / inner.width,
      (outer.height - 80) / inner.height,
    ),
  );
  const width = outer.width / scale,
    height = outer.height / scale;
  canvas.viewbox({
    x: inner.x - (width - inner.width) / 2 - left / (2 * scale),
    y: inner.y - (height - inner.height) / 2,
    width,
    height,
  });
}
function installPalette(model: Modeler) {
  const palette = model.get<{
    registerProvider: (priority: number, provider: object) => void;
  }>("palette");
  const titles: Record<string, string> = {
    "hand-tool": "移动画布",
    "lasso-tool": "框选",
    "space-tool": "调整间距",
    "global-connect-tool": "连线",
    "create.start-event": "开始",
    "create.end-event": "结束",
    "create.exclusive-gateway": "排他网关",
    "tool-separator": "",
  };
  palette.registerProvider(500, {
    getPaletteEntries: () => (entries: Record<string, { title: string }>) => {
      for (const id of Object.keys(entries)) {
        if (id in titles) entries[id].title = titles[id];
        else delete entries[id];
      }
      function create(type: string, title: string, icon: string) {
        const start = (event: Event) => {
          const shape = model
            .get<{ createShape: (o: object) => Shape }>("elementFactory")
            .createShape({ type });
          model
            .get<{ start: (e: Event, s: Shape) => void }>("create")
            .start(event, shape);
        };
        return {
          group: "activity",
          title,
          className: "bpmn-icon-" + icon,
          action: { click: start, dragstart: start },
        };
      }
      return {
        ...entries,
        "create.parallel": create(
          "bpmn:ParallelGateway",
          "并行网关",
          "gateway-parallel",
        ),
        "create.user": create("bpmn:UserTask", "用户任务", "user-task"),
      };
    },
  });
}
const moddleExtensions = {
  ops: {
    name: "Operations",
    uri: "urn:mamre:itsm",
    prefix: "ops",
    xml: { tagAlias: "lowerCase" },
    types: [
      {
        name: "TaskInfo",
        extends: ["bpmn:UserTask"],
        properties: ["kind", "owner", "input", "scriptId", "scriptVersion"].map(
          (name) => ({
            name,
            isAttr: true,
            type: "String",
          }),
        ),
      },
    ],
  },
};
export function Path({ ticket, xml }: { ticket: Ticket; xml: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const viewer = new Viewer({ container: ref.current!, moddleExtensions });
    let alive = true;
    viewer
      .importXML(xml)
      .then(() => {
        if (!alive) return;
        const canvas = viewer.get<Canvas>("canvas");
        fit(canvas);
        for (const node of new Set(
          ticket.events.map((e) => e.node).filter(Boolean),
        ))
          canvas.addMarker(node, "past");
        for (const task of ticket.tasks) canvas.addMarker(task.node, "current");
      })
      .catch(() => {
        if (alive) setError("无法显示流程图");
      });
    return () => {
      alive = false;
      viewer.destroy();
    };
  }, [xml, ticket]);
  return (
    <>
      <p>
        <Tag color="blue">当前任务</Tag> <Tag color="green">有办理记录</Tag>{" "}
        {error}
      </p>
      <div className="path" ref={ref} />
    </>
  );
}
function Properties({ m, el, draft }: { m: Modeler; el: Shape; draft: Draft }) {
  const { state } = useDesk();
  const bo = el.businessObject;
  const script = state.scripts.find((s) => s.id === bo.scriptId);
  const pinned = script?.versions.find(
    (v) => String(v.version) === bo.scriptVersion,
  );
  const modeling = m.get<Modeling>("modeling");
  function update(values: Record<string, unknown>) {
    modeling.updateProperties(el, values);
  }
  const conditions = [
    { value: "default", label: "默认路径" },
    { value: "${urgent}", label: "优先级为 P1" },
    { value: "${production}", label: "生产环境" },
    { value: "${highRisk}", label: "高风险变更" },
  ];
  return (
    <div className="props">
      <small>
        {el.type.split(":")[1]} · {el.id}
      </small>
      <label>
        名称
        <Input
          aria-label="节点名称"
          value={bo.name || ""}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      {el.type === "bpmn:UserTask" && (
        <>
          <label>
            任务类型
            <Select
              placeholder="选择类型"
              options={Object.entries(labels).map(([value, label]) => ({
                value,
                label,
              }))}
              value={bo.kind}
              onChange={(kind) =>
                update({
                  kind,
                  ...(!bo.name || bo.name === labels[bo.kind]
                    ? { name: labels[kind] }
                    : {}),
                  input: undefined,
                  scriptId: undefined,
                  scriptVersion: undefined,
                })
              }
            />
          </label>
          <label>
            办理人
            <Select
              placeholder="选择办理人"
              value={bo.owner}
              options={options([...state.people, "申请人"])}
              onChange={(owner) => update({ owner })}
            />
          </label>
          {bo.kind === "script" && (
            <>
              <label>
                已发布脚本
                <Select
                  aria-label="已发布脚本"
                  placeholder="请选择脚本"
                  showSearch={{ optionFilterProp: "label" }}
                  value={bo.scriptId || undefined}
                  options={state.scripts
                    .filter(
                      (s) => s.versions.length && (!s.archived || s === script),
                    )
                    .map((s) => {
                      const last = s.versions.at(-1)!;
                      return {
                        value: s.id,
                        label: last.name + " · " + last.language,
                        disabled: s.archived,
                      };
                    })}
                  onChange={(scriptId) =>
                    update({
                      scriptId,
                      ...(bo.name === labels.script
                        ? {
                            name: state.scripts
                              .find((s) => s.id === scriptId)!
                              .versions.at(-1)!.name,
                          }
                        : {}),
                      scriptVersion: String(
                        state.scripts.find((s) => s.id === scriptId)!.versions
                          .length,
                      ),
                      input: undefined,
                    })
                  }
                />
              </label>
              <label>
                固定版本
                <Select
                  aria-label="固定版本"
                  placeholder="请选择版本"
                  value={bo.scriptVersion || undefined}
                  disabled={!script || script.archived}
                  options={script?.versions
                    .map((v) => ({
                      value: String(v.version),
                      label:
                        "v" + v.version + " · " + v.language + " · " + v.name,
                    }))
                    .reverse()}
                  onChange={(scriptVersion) =>
                    update({ scriptVersion, input: undefined })
                  }
                />
              </label>
              {script?.archived ? (
                <small>脚本已归档，请更换脚本</small>
              ) : !pinned ? (
                <small>请先在脚本管理中发布并选择有效版本</small>
              ) : (
                <small>
                  {pinned.name} · {pinned.language}
                  <br />
                  模拟执行，TARGET 取工单配置项
                </small>
              )}
            </>
          )}
          {(bo.kind === "job" ||
            (bo.kind === "script" && pinned?.needsInput)) && (
            <label>
              {bo.kind === "job" ? "复检输入" : "INPUT · 必填字段"}
              <Select
                placeholder="选择必填字段"
                value={bo.input || undefined}
                options={draft.fields
                  .filter((f) => f.required)
                  .map((f) => ({ value: f.key, label: f.label }))}
                onChange={(input) => update({ input })}
              />
            </label>
          )}
        </>
      )}
      {el.type === "bpmn:Task" && (
        <Button
          onClick={() =>
            m
              .get<{
                replaceElement: (el: Shape, attrs: object) => void;
              }>("bpmnReplace")
              .replaceElement(el, { type: "bpmn:UserTask" })
          }
        >
          转换为用户任务
        </Button>
      )}
      {el.type === "bpmn:SequenceFlow" &&
        bo.sourceRef?.$type === "bpmn:ExclusiveGateway" && (
          <label>
            分支路由
            <Select
              options={conditions}
              value={
                bo.sourceRef.default === bo
                  ? "default"
                  : bo.conditionExpression?.body
              }
              onChange={(value) => {
                const parent = m
                  .get<{ get: (id: string) => Shape }>("elementRegistry")
                  .get(bo.sourceRef.id);
                if (value === "default" || bo.sourceRef.default === bo)
                  modeling.updateProperties(parent, {
                    default: value === "default" ? bo : undefined,
                  });
                update({
                  conditionExpression:
                    value === "default"
                      ? undefined
                      : m
                          .get<{
                            create: (name: string, data: object) => unknown;
                          }>("moddle")
                          .create("bpmn:FormalExpression", { body: value }),
                  name: conditions.find((c) => c.value === value)?.label,
                });
              }}
            />
          </label>
        )}
      <Button
        danger
        icon={<DeleteOutlined />}
        onClick={() => modeling.removeElements([el])}
      >
        移除选中项
      </Button>
    </div>
  );
}
function Editor({ service }: { service: Service }) {
  const { submit, busy, go, state } = useDesk();
  const [draft, set] = useState<Draft>(service.draft);
  const [rev, setRev] = useState(state.revision);
  const [tab, change] = useState("flow");
  const [node, select] = useState<Shape>();
  const [, refresh] = useState(0);
  const [problem, setProblem] = useState("");
  const [ready, setReady] = useState(false);
  const host = useRef<HTMLDivElement>(null),
    model = useRef<Modeler | null>(null),
    file = useRef<HTMLInputElement>(null);
  const { message } = App.useApp();
  const [dirty, mark] = useState(false);
  const [source, load] = useState(service.draft.xml);
  function patch(values: Partial<Draft>) {
    mark(true);
    set({ ...draft, ...values });
  }
  useEffect(() => {
    let mounted = true;
    const m = new Modeler({ container: host.current!, moddleExtensions });
    installPalette(m);
    model.current = m;
    setReady(false);
    select(undefined);
    m.importXML(source)
      .then(({ warnings }) => {
        if (!mounted) return;
        setProblem(warnings.length ? "导入提示：" + String(warnings[0]) : "");
        setReady(true);
        const canvas = m.get<Canvas>("canvas");
        if (host.current?.offsetWidth) fit(canvas, 102);
        const registry = m.get<ElementRegistry>("elementRegistry");
        function highlightScripts() {
          for (const el of registry.filter((e) => e.type === "bpmn:UserTask")) {
            if (el.businessObject.kind === "script")
              canvas.addMarker(el.id, "script-step");
            else canvas.removeMarker(el.id, "script-step");
          }
        }
        highlightScripts();
        m.on(
          "selection.changed",
          ({ newSelection }: { newSelection: Shape[] }) =>
            select(newSelection[0]),
        );
        m.on("commandStack.changed", () => {
          highlightScripts();
          mark(true);
          refresh((x) => x + 1);
        });
      })
      .catch((e) => {
        if (mounted) setProblem("模型无法加载：" + e.message);
      });
    return () => {
      mounted = false;
      m.destroy();
    };
  }, [source]);
  useEffect(() => {
    if (tab === "flow" && ready) fit(model.current!.get<Canvas>("canvas"), 102);
  }, [tab, ready]);
  useEffect(() => {
    if (!dirty) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);
  async function send(command: string) {
    const xml = (await model.current!.saveXML({ format: true })).xml!;
    if (command === "export") {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob([xml], { type: "application/xml" }),
      );
      a.download = service.key + ".bpmn";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      return;
    }
    await submit(
      command,
      { draft: { ...draft, xml }, key: service.key, revision: rev },
      () => {
        mark(false);
        setRev(rev + 1);
        go("studio/" + service.key);
      },
    );
  }
  function revise(index: number, values: object) {
    patch({
      fields: draft.fields.map((f, i) =>
        i === index ? { ...f, ...values } : f,
      ),
    });
  }
  const command = (action: string, label: string) => (
    <Button
      type={action === "publish" ? "primary" : "default"}
      disabled={!ready || busy}
      onClick={() => void send(action)}
    >
      {label}
    </Button>
  );
  return (
    <Card className="editor" data-unsaved={dirty ? "yes" : "no"}>
      <div className="row">
        <Button
          aria-label="返回列表"
          icon={<ArrowLeftOutlined />}
          onClick={() => go("studio")}
        />
        <h2>{draft.name || "新建服务"}</h2>
        {dirty && <Tag color="orange">未保存</Tag>}
        <div className="grow" />
        {command("save", "保存草稿")}
        {command("validate", "校验")}
        {command("publish", "发布流程")}
      </div>
      {rev !== state.revision && (
        <Alert
          type="warning"
          title="数据版本有变化。请导出流程备份后重新进入，避免覆盖其他更新。"
        />
      )}
      <Tabs
        activeKey={tab}
        onChange={change}
        items={[
          { key: "fields", label: "服务与表单" },
          { key: "flow", label: "BPMN 2.0 编排" },
          {
            key: "versions",
            label: "受理版本 (" + service.versions.length + ")",
          },
        ]}
      />
      {tab === "fields" && (
        <div className="fieldeditor">
          <div className="twocol">
            <label>
              服务名称
              <Input
                value={draft.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <label>
              类型
              <Select
                value={draft.type}
                options={options(types)}
                onChange={(type) => patch({ type })}
              />
            </label>
          </div>
          <label>
            服务说明
            <Input
              value={draft.description}
              onChange={(e) => patch({ description: e.target.value })}
            />
          </label>
          <h3>申请字段</h3>
          <p>
            工单标题、配置项、优先级和关联单为公共字段。变更单另含风险与时间窗口。
          </p>
          {draft.fields.map((f, i) => (
            <div className="row fieldrow" key={i}>
              <Input
                placeholder="字段名称"
                value={f.label}
                onChange={(e) => revise(i, { label: e.target.value })}
              />
              <Input
                placeholder="英文标识"
                value={f.key}
                onChange={(e) => revise(i, { key: e.target.value })}
              />
              <Select
                value={f.kind}
                options={[
                  { value: "text", label: "文本" },
                  { value: "select", label: "单选" },
                  { value: "number", label: "数字" },
                ]}
                onChange={(kind) => revise(i, { kind })}
              />
              {f.kind === "select" && (
                <Input
                  value={f.options}
                  placeholder="选项用英文逗号分隔"
                  onChange={(e) => revise(i, { options: e.target.value })}
                />
              )}
              <Switch
                checked={f.required}
                checkedChildren="必填"
                unCheckedChildren="选填"
                onChange={(required) => revise(i, { required })}
              />
              <Button
                aria-label="移除字段"
                icon={<DeleteOutlined />}
                onClick={() =>
                  patch({ fields: draft.fields.filter((_, j) => j !== i) })
                }
              />
            </div>
          ))}
          <Button
            icon={<PlusOutlined />}
            onClick={() =>
              patch({
                fields: [
                  ...draft.fields,
                  {
                    kind: "text",
                    label: "",
                    key: "",
                    options: "",
                    required: true,
                  },
                ],
              })
            }
          >
            增加字段
          </Button>
        </div>
      )}
      <div style={{ display: tab === "flow" ? "block" : "none" }}>
        <div className="row toolbar">
          <Button
            icon={<UploadOutlined />}
            onClick={() => file.current?.click()}
          >
            导入 XML
          </Button>
          <input
            hidden
            ref={file}
            type="file"
            accept=".bpmn,.xml"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              if (f.size > 300000) return void message.error("文件超过 300 KB");
              const xml = await f.text();
              if (
                /<!DOCTYPE/i.test(xml) ||
                new DOMParser()
                  .parseFromString(xml, "application/xml")
                  .querySelector("parsererror")
              )
                return void message.error("无效的 XML");
              if (!dirty || confirm("导入将替换当前未保存的流程，是否继续？")) {
                load(xml);
                mark(true);
              }
            }}
          />
          <Button
            icon={<DownloadOutlined />}
            disabled={!ready}
            onClick={() => void send("export")}
          >
            导出 XML
          </Button>
          <Button
            disabled={!ready}
            onClick={() =>
              model.current?.get<CommandStack>("commandStack").undo()
            }
          >
            撤销
          </Button>
          <Button
            disabled={!ready}
            onClick={() => fit(model.current!.get<Canvas>("canvas"), 102)}
          >
            适应画布
          </Button>
          <div className="grow" />
          <Tag color="cyan">脚本执行节点</Tag>
          <Tag color="green">Activiti · BPMN 2.0</Tag>
        </div>
        {problem && <Alert title={problem} type="warning" />}
        <div className="studio">
          <div className="diagram" ref={host} />
          <div className="side">
            <h3>节点属性</h3>
            {node ? (
              <Properties m={model.current!} el={node} draft={draft} />
            ) : (
              <>
                <p>
                  选中任务可设置类型、办理人、脚本版本与输入。拖动节点调整位置，拖出箭头建立连线。
                </p>
                <p>
                  从左侧拖入用户任务、排他网关或并行网关，再选中连线配置条件。
                </p>
                <p>
                  排他分支需设置一条条件线和一条默认线。并行分支请使用成对的并行网关。
                </p>
              </>
            )}
          </div>
        </div>
      </div>
      {tab === "versions" && (
        <>
          <p>首次发布自动受理，后续发布需选择版本。在办单继续使用原版本。</p>
          <Table
            rowKey="version"
            scroll={{ x: 520 }}
            dataSource={[...service.versions].reverse()}
            columns={[
              { title: "版本", render: (_, v) => "v" + v.version },
              { title: "服务", dataIndex: "name" },
              { title: "发布时间", render: (_, v) => date(v.published) },
              {
                title: "目录受理",
                render: (_, v) => (
                  <Button
                    disabled={busy}
                    onClick={() =>
                      submit(
                        "bind",
                        {
                          key: service.key,
                          version: v.version === service.active ? 0 : v.version,
                        },
                        () => setRev(state.revision + 1),
                      )
                    }
                  >
                    {v.version === service.active
                      ? "停用当前版本"
                      : "使用此版本"}
                  </Button>
                ),
              },
            ]}
          />
        </>
      )}
    </Card>
  );
}
const blankXml = `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:ops="urn:mamre:itsm" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" targetNamespace="urn:mamre:itsm">
<bpmn:process id="Service" isExecutable="true"><bpmn:startEvent id="start"/><bpmn:userTask id="work" name="人工处理" ops:owner="林晨" ops:kind="work"/><bpmn:endEvent id="done"/>
<bpmn:sequenceFlow id="first" sourceRef="start" targetRef="work"/><bpmn:sequenceFlow id="last" sourceRef="work" targetRef="done"/></bpmn:process>
<bpmndi:BPMNDiagram id="diagram"><bpmndi:BPMNPlane id="plane" bpmnElement="Service">
<bpmndi:BPMNShape id="a" bpmnElement="start"><dc:Bounds x="160" y="180" width="36" height="36"/></bpmndi:BPMNShape>
<bpmndi:BPMNShape id="b" bpmnElement="work"><dc:Bounds x="300" y="162" width="120" height="72"/></bpmndi:BPMNShape>
<bpmndi:BPMNShape id="c" bpmnElement="done"><dc:Bounds x="524" y="180" width="36" height="36"/></bpmndi:BPMNShape>
<bpmndi:BPMNEdge id="d" bpmnElement="first"><di:waypoint x="196" y="198"/><di:waypoint x="300" y="198"/></bpmndi:BPMNEdge>
<bpmndi:BPMNEdge id="e" bpmnElement="last"><di:waypoint x="420" y="198"/><di:waypoint x="524" y="198"/></bpmndi:BPMNEdge>
</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;
export function Studio({ selected }: { selected?: string }) {
  const { state, go } = useDesk();
  const [key] = useState(
    () => "service_" + crypto.randomUUID().replaceAll("-", ""),
  );
  const found = state.services.find((s) => s.key === selected);
  if (found) return <Editor service={found} />;
  if (selected === "new" || selected?.startsWith("copy-")) {
    const base =
      state.services.find((s) => s.key === selected.slice(5)) ||
      state.services[0];
    return (
      <Editor
        service={{
          key,
          active: 0,
          versions: [],
          draft:
            selected === "new"
              ? {
                  name: "新服务",
                  description: "",
                  type: "请求",
                  fields: [],
                  xml: blankXml,
                }
              : { ...base.draft, name: base.draft.name + " 副本" },
        }}
      />
    );
  }
  return (
    <Card>
      <div className="row toolbar">
        <h2>服务与流程</h2>
        <div className="grow" />
        <Tooltip title="从开始、人工处理和结束三个节点开始设计">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => go("studio/new")}
          >
            新建服务
          </Button>
        </Tooltip>
      </div>
      <Table
        scroll={{ x: 710 }}
        rowKey="key"
        dataSource={state.services}
        columns={[
          {
            title: "服务草稿",
            render: (_, s) => (
              <button className="subject" onClick={() => go("studio/" + s.key)}>
                {s.draft.name}
              </button>
            ),
          },
          { title: "类型", render: (_, s) => <Type value={s.draft.type} /> },
          { title: "申请字段", render: (_, s) => s.draft.fields.length },
          {
            title: "最新发布",
            render: (_, s) =>
              s.versions.length ? "v" + s.versions.length : "未发布",
          },
          {
            title: "受理版本",
            render: (_, s) =>
              s.active ? <Tag color="green">v{s.active} 受理中</Tag> : "未启用",
          },
          {
            title: "操作",
            render: (_, s) => (
              <Space>
                <Button type="link" onClick={() => go("studio/" + s.key)}>
                  设计
                </Button>
                <Button type="link" onClick={() => go("studio/copy-" + s.key)}>
                  复制
                </Button>
              </Space>
            ),
          },
        ]}
      />
    </Card>
  );
}
