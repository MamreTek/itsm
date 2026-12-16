import { useState } from "react";
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Progress,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
} from "antd";
import {
  ArrowRightOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
  InboxOutlined,
  SearchOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import {
  active,
  date,
  options,
  overdue,
  priorities,
  types,
  useDesk,
  type Ticket,
} from "./api";

export const color: Record<string, string> = {
  P1: "red",
  P2: "orange",
  P3: "blue",
  P4: "default",
  事件: "volcano",
  请求: "blue",
  问题: "purple",
  变更: "cyan",
  发布: "geekblue",
};
export function Type({ value }: { value: string }) {
  return <Tag color={color[value]}>{value}</Tag>;
}
export function Deadline({ t }: { t: Ticket }) {
  const { now } = useDesk();
  const target = t.responded ? t.due : t.respondBy;
  const diff = Date.parse(target) - now;
  const mins = Math.ceil(Math.abs(diff) / 60000);
  return t.closed ? (
    <Tag color={t.status === "已交付" ? "green" : "red"}>{t.status}</Tag>
  ) : (
    <Tooltip title={"响应 " + date(t.respondBy) + " · 解决 " + date(t.due)}>
      <span className={diff < 0 ? "bad" : diff < 600000 ? "warn" : "good"}>
        <ClockCircleOutlined />{" "}
        {diff < 0 ? "已超时 " : t.responded ? "解决剩余 " : "响应剩余 "}
        {mins >= 60 ? Math.floor(mins / 60) + "h " : ""}
        {mins % 60}m
      </span>
    </Tooltip>
  );
}
export function Queue({ initial }: { initial: string }) {
  const {
    state: { tickets },
    open,
    actor,
    now,
  } = useDesk();
  const [view, setView] = useState("all"),
    [type, setType] = useState<string | undefined>(
      types.includes(initial) ? initial : undefined,
    ),
    [priority, setPriority] = useState<string>(),
    [q, search] = useState(types.includes(initial) ? "" : initial);
  const [owner, setOwner] = useState<string>();
  const views = [
    {
      id: "all",
      label: "全部工单",
      icon: <FileTextOutlined />,
      rows: tickets,
      color: "#245fdb",
    },
    {
      id: "my",
      label: "我的待办",
      icon: <InboxOutlined />,
      rows: tickets.filter((t) => t.tasks.some((x) => x.owner === actor)),
      color: "#7553c7",
    },
    {
      id: "late",
      label: "SLA 超时",
      icon: <WarningOutlined />,
      rows: tickets.filter((t) => overdue(t, now)),
      color: "#ca490e",
    },
    {
      id: "done",
      label: "已结束",
      icon: <CheckCircleOutlined />,
      rows: tickets.filter((t) => t.closed),
      color: "#02866e",
    },
    {
      id: "blocked",
      label: "复检异常",
      rows: tickets.filter((t) => ["待处置", "待核实"].includes(t.status)),
    },
    {
      id: "sent",
      label: "我发起的",
      rows: tickets.filter((t) => t.actor === actor),
    },
    { id: "active", label: "处理中", rows: tickets.filter((t) => !t.closed) },
  ];
  const list = views
    .find((v) => v.id === view)!
    .rows.filter(
      (t) =>
        (!type || type === t.type) &&
        (!priority || priority === t.priority) &&
        (!owner || t.tasks.some((a) => a.owner === owner)) &&
        [t.id, t.asset, t.title, t.actor]
          .join(" ")
          .toLowerCase()
          .includes(q.trim().toLowerCase()),
    );
  function reset() {
    search("");
    setPriority(undefined);
    setType(undefined);
    setOwner(undefined);
  }
  return (
    <>
      <div className="metrics">
        {views.slice(0, 4).map((v) => (
          <button
            key={v.id}
            aria-pressed={view === v.id}
            onClick={() => {
              reset();
              setView(v.id);
            }}
          >
            <span
              className="statIcon"
              style={{ color: v.color, background: v.color + "10" }}
            >
              {v.icon}
            </span>
            <span>
              {v.label}
              <strong>{v.rows.length}</strong>
            </span>
          </button>
        ))}
      </div>
      <Card className="gridcard">
        <div className="row">
          <h2>工单队列</h2>
          <div className="grow" />
          <Select
            aria-label="工单视图"
            style={{ width: 125 }}
            value={view}
            onChange={setView}
            options={views.map((v) => ({ label: v.label, value: v.id }))}
          />
        </div>
        <div className="filters">
          <Input
            prefix={<SearchOutlined />}
            placeholder="编号、标题、配置项、申请人"
            value={q}
            onChange={(e) => search(e.target.value)}
            allowClear
          />
          <Select
            placeholder="工单类型"
            allowClear
            value={type}
            onChange={setType}
            options={options(types)}
          />
          <Select
            placeholder="优先级"
            allowClear
            value={priority}
            onChange={setPriority}
            options={options(priorities)}
          />
          <Select
            placeholder="处理人"
            allowClear
            value={owner}
            onChange={setOwner}
            options={options([
              ...new Set(tickets.flatMap((t) => t.tasks.map((a) => a.owner))),
            ])}
          />
          <Button
            onClick={() => {
              reset();
              setView("all");
            }}
          >
            重置
          </Button>
        </div>
        <Table
          size="middle"
          rowKey="id"
          scroll={{ x: 1030 }}
          pagination={{
            defaultPageSize: 10,
            showTotal: (n) => "共 " + n + " 张",
            showSizeChanger: true,
          }}
          dataSource={list}
          columns={[
            {
              title: "工单 / 配置项",
              width: 255,
              render: (_, t) => (
                <div>
                  <button className="subject" onClick={() => open(t.id)}>
                    {t.title}
                  </button>
                  <div className="meta">
                    {t.id} · {t.asset}
                  </div>
                </div>
              ),
            },
            {
              title: "类型",
              dataIndex: "type",
              width: 75,
              render: (v) => <Type value={v} />,
            },
            {
              title: "优先级",
              width: 95,
              sorter: (a, b) => a.priority.localeCompare(b.priority),
              render: (_, t) => (
                <span className={t.priority}>
                  <b>●</b> {t.priority}
                </span>
              ),
            },
            {
              title: "当前节点",
              render: (_, t) =>
                t.tasks.length
                  ? t.tasks.map((a) => (
                      <div key={a.id}>
                        {a.name}{" "}
                        {["待处置", "待核实"].includes(t.status) && (
                          <Tag color="orange">{t.status}</Tag>
                        )}
                      </div>
                    ))
                  : t.status,
            },
            {
              title: "处理人",
              width: 110,
              render: (_, t) => t.tasks.map((a) => a.owner).join("、") || "—",
            },
            {
              title: "SLA 时限",
              width: 182,
              sorter: (a, b) =>
                (a.responded ? a.due : a.respondBy).localeCompare(
                  b.responded ? b.due : b.respondBy,
                ),
              render: (_, t) => <Deadline t={t} />,
            },
            {
              title: "创建时间",
              width: 140,
              sorter: (a, b) => a.created.localeCompare(b.created),
              render: (_, t) => date(t.created),
            },
            {
              title: "操作",
              width: 68,
              fixed: "end",
              render: (_, t) => (
                <Button
                  type="link"
                  style={{ padding: 0 }}
                  onClick={() => open(t.id)}
                >
                  {t.tasks.some((a) => a.owner === actor) ? "办理" : "查看"}
                </Button>
              ),
            },
          ]}
        />
      </Card>
    </>
  );
}
export function Catalog() {
  const { state, intake } = useDesk();
  const [q, search] = useState("");
  return (
    <>
      <Input
        style={{ maxWidth: 400, marginBottom: 16 }}
        prefix={<SearchOutlined />}
        placeholder="查找已发布服务"
        value={q}
        allowClear
        onChange={(e) => search(e.target.value)}
      />
      <div className="catalog">
        {state.services
          .filter(
            (s) =>
              active(s) &&
              [active(s).name, active(s).description, active(s).type]
                .join("")
                .includes(q.trim()),
          )
          .map((s) => {
            const d = active(s);
            return (
              <Card key={s.key}>
                <div className="row">
                  <Type value={d.type} />
                  <span className="meta">受理版本 v{s.active}</span>
                </div>
                <h2>{d.name}</h2>
                <p>{d.description}</p>
                <Button type="primary" onClick={() => intake(s)}>
                  发起申请 <ArrowRightOutlined />
                </Button>
              </Card>
            );
          })}
      </div>
      {!state.services.some(
        (s) =>
          active(s) &&
          [active(s).name, active(s).description, active(s).type]
            .join("")
            .includes(q.trim()),
      ) && <Card>没有匹配的受理服务</Card>}
    </>
  );
}
export function Alerts() {
  const { state, intake, open } = useDesk();
  const target = state.services.find(
    (s) => s.key === "incident" && active(s)?.type === "事件",
  );
  return (
    <Card>
      <Table
        rowKey="id"
        scroll={{ x: 760 }}
        dataSource={state.alerts}
        pagination={false}
        columns={[
          { title: "告警编号", dataIndex: "id" },
          { title: "监控事件", dataIndex: "title" },
          {
            title: "优先级",
            dataIndex: "priority",
            render: (v) => <Type value={v} />,
          },
          { title: "配置项", dataIndex: "asset" },
          {
            title: "处置",
            render: (_, a) =>
              a.ticket ? (
                <Button type="link" onClick={() => open(a.ticket!)}>
                  {a.ticket} ·{" "}
                  {state.tickets.find((t) => t.id === a.ticket)?.status}
                </Button>
              ) : (
                <Button
                  disabled={!target}
                  onClick={() => target && intake(target, a)}
                >
                  {target ? "转故障单" : "故障服务已停用"}
                </Button>
              ),
          },
        ]}
      />
    </Card>
  );
}
export function Assets() {
  const { state, go } = useDesk();
  return (
    <Card>
      <Table
        rowKey="id"
        scroll={{ x: 580 }}
        pagination={false}
        dataSource={state.assets.map((id) => ({
          id,
          items: state.tickets.filter((t) => t.asset === id),
        }))}
        columns={[
          { title: "配置项", dataIndex: "id" },
          {
            title: "环境",
            render: (_, a) => (a.id.startsWith("web-") ? "测试" : "生产"),
          },
          {
            title: "在办工单",
            render: (_, a) => a.items.filter((t) => !t.closed).length,
          },
          {
            title: "变更窗口",
            render: (_, a) =>
              a.items
                .filter((t) => t.start && !t.closed)
                .map((t) => (
                  <div key={t.id}>
                    {date(t.start)} 至 {date(t.end)}
                  </div>
                )),
          },
          {
            title: "关联记录",
            render: (_, a) => (
              <Button type="link" onClick={() => go("queue/" + a.id)}>
                全部 {a.items.length} 单
              </Button>
            ),
          },
        ]}
      />
    </Card>
  );
}
export function Reports() {
  const {
    state: { tickets },
    go,
    now,
  } = useDesk();
  return (
    <Card title="服务量与积压">
      <Table
        pagination={false}
        scroll={{ x: 640 }}
        rowKey="type"
        dataSource={types.map((type) => ({
          type,
          items: tickets.filter((t) => t.type === type),
        }))}
        columns={[
          {
            title: "分类",
            render: (_, v) => (
              <Button type="link" onClick={() => go("queue/" + v.type)}>
                {v.type}
              </Button>
            ),
          },
          { title: "总量", render: (_, v) => v.items.length },
          {
            title: "未交付",
            render: (_, v) =>
              v.items.filter((t) => t.status === "未交付").length,
          },
          {
            title: "在办超时",
            render: (_, v) => v.items.filter((t) => overdue(t, now)).length,
          },
          {
            title: "已拒绝",
            render: (_, v) =>
              v.items.filter((t) => t.status === "已拒绝").length,
          },
          {
            title: "已交付占比",
            width: "45%",
            render: (_, v) => (
              <Progress
                percent={Math.round(
                  (100 * v.items.filter((t) => t.status === "已交付").length) /
                    (v.items.length || 1),
                )}
              />
            ),
          },
        ]}
      />
    </Card>
  );
}
export function Sla() {
  const { state, submit, busy } = useDesk();
  return (
    <Card title="响应与解决目标 · 分钟">
      {priorities.map((p) => (
        <Form
          key={p}
          className="policy"
          initialValues={state.sla[p]}
          onFinish={(b) => submit("sla", { ...b, priority: p })}
        >
          <Space wrap>
            <Type value={p} />
            <Form.Item
              label="首次响应"
              name="response"
              rules={[{ required: true }]}
            >
              <InputNumber min={1} max={43199} precision={0} />
            </Form.Item>
            <Form.Item
              label="解决时限"
              name="resolve"
              rules={[{ required: true }]}
            >
              <InputNumber min={2} max={43200} precision={0} />
            </Form.Item>
            <Form.Item>
              <Button htmlType="submit" loading={busy}>
                保存 {p}
              </Button>
            </Form.Item>
          </Space>
        </Form>
      ))}
    </Card>
  );
}
