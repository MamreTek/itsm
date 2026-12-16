import { useState, lazy, Suspense } from "react";
import {
  Alert,
  Button,
  Card,
  DatePicker,
  Descriptions,
  Drawer,
  Form,
  Input,
  InputNumber,
  Select,
  Space,
  Switch,
  Tabs,
  Tag,
  Timeline,
} from "antd";
import {
  active,
  date,
  labels,
  options,
  priorities,
  serving,
  useDesk,
  type Alarm,
  type Service,
  type Task,
  type Ticket,
} from "./api";
import { Deadline, Type } from "./Queue";
const Path = lazy(() => import("./Studio").then((m) => ({ default: m.Path })));
export function Intake({
  s,
  alarm,
  close,
}: {
  s: Service;
  alarm?: Alarm;
  close: () => void;
}) {
  const { state, actor, open, submit, busy } = useDesk();
  const d = active(s);
  const [revision] = useState(state.revision);
  const [form] = Form.useForm();
  return (
    <Drawer
      open
      title={d.name + " · v" + d.version}
      size={560}
      onClose={close}
      footer={
        <div className="end">
          <Button onClick={close}>取消</Button>
          <Button type="primary" loading={busy} onClick={() => form.submit()}>
            提交工单
          </Button>
        </div>
      }
    >
      <div className="row">
        <Type value={d.type} />
        申请人 · {actor}
      </div>
      <p>{d.description}</p>
      {revision !== state.revision && (
        <Alert type="warning" title="数据已更新，请重新打开目录确认版本" />
      )}
      <Form
        layout="vertical"
        form={form}
        initialValues={{
          title: alarm?.title,
          asset: alarm?.asset,
          priority: alarm?.priority || "P3",
        }}
        onFinish={(b) =>
          submit(
            "create",
            {
              ...b,
              values: b.values || {},
              revision,
              key: s.key,
              version: d.version,
              alert: alarm?.id,
              start: b.window?.[0].toISOString(),
              end: b.window?.[1].toISOString(),
              window: undefined,
            },
            (id) => {
              close();
              open(id);
            },
          )
        }
      >
        <Form.Item
          label="工单标题"
          name="title"
          rules={[{ required: true, whitespace: true }]}
        >
          <Input placeholder="简述目标或故障现象" maxLength={100} />
        </Form.Item>
        <div className="twocol">
          <Form.Item label="配置项" name="asset" rules={[{ required: true }]}>
            <Select
              showSearch
              disabled={!!alarm}
              options={options(state.assets)}
            />
          </Form.Item>
          <Form.Item
            label="优先级"
            name="priority"
            rules={[{ required: true }]}
          >
            <Select disabled={!!alarm} options={options(priorities)} />
          </Form.Item>
        </div>
        {d.type === "变更" && (
          <>
            <Form.Item
              name="window"
              label="变更窗口 · 本地时间"
              rules={[{ required: true }]}
            >
              <DatePicker.RangePicker
                showTime
                format="MM-DD HH:mm"
                style={{ width: "100%" }}
              />
            </Form.Item>
            <Form.Item name="risk" valuePropName="checked" label="高风险变更">
              <Switch />
            </Form.Item>
          </>
        )}
        {d.fields.map((f) => (
          <Form.Item
            key={f.key}
            label={f.label}
            name={["values", f.key]}
            rules={[{ required: f.required, whitespace: f.kind === "text" }]}
          >
            {f.kind === "number" ? (
              <InputNumber precision={6} style={{ width: "100%" }} />
            ) : f.kind === "select" ? (
              <Select options={options(f.options.split(","))} />
            ) : (
              <Input.TextArea
                maxLength={1000}
                autoSize={{ minRows: 2, maxRows: 5 }}
              />
            )}
          </Form.Item>
        ))}
        <Form.Item label="关联工单" name="related">
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            options={state.tickets.map((t) => ({
              label: t.id + " · " + t.title,
              value: t.id,
            }))}
          />
        </Form.Item>
      </Form>
    </Drawer>
  );
}
function Action({ t, task }: { t: Ticket; task: Task }) {
  const { actor, switchTo, busy, state, submit } = useDesk();
  const [note, setNote] = useState(""),
    [to, setTo] = useState<string>();
  const record = t.checks[task.node];
  const [result, setResult] = useState("pass");
  const pinned = state.scripts.find((s) => s.id === task.scriptId)?.versions[
    Number(task.scriptVersion) - 1
  ];
  const nextAttempt = (record?.attempt || 0) + 1;
  const mine = actor === task.owner;
  function action(name: string) {
    if (
      (name === "stop" || name === "reject") &&
      !confirm("将结束工单 " + t.id + " 和全部待办，保留办理记录。确认继续？")
    )
      return;
    void submit(
      "act",
      {
        action: name,
        note,
        to,
        id: t.id,
        task: task.id,
        attempt: name === "runScript" ? nextAttempt : record?.attempt || 1,
        result: name === "runScript" ? result : undefined,
      },
      () => {
        setNote("");
        setTo(undefined);
        setResult("pass");
      },
    );
  }
  const jobs =
    record?.stage === "unknown"
      ? [
          ["confirmPass", "核对合格"],
          ["confirmAttention", "核对需关注"],
          ["confirmFail", "核对失败"],
        ]
      : ["fail", "attention"].includes(record?.stage)
        ? record.attempt < 5
          ? [["retry", "重新复检"]]
          : []
        : [
            ["pass", "复检合格"],
            ["attention", "检查需关注"],
            ["fail", "技术失败"],
            ["unknown", "结果未知"],
          ];
  if (["attention", "fail"].includes(record?.stage))
    jobs.push(["stop", "终止交付"]);
  const scriptActions =
    record?.stage === "unknown"
      ? [
          ["confirmPass", "核对成功"],
          ["confirmFail", "核对失败"],
        ]
      : nextAttempt <= 5
        ? [["runScript", record ? "重试脚本" : "模拟执行"]]
        : [];
  if (record?.stage === "fail") scriptActions.push(["stop", "终止交付"]);
  const actions =
    task.kind === "script"
      ? scriptActions
      : task.kind === "job"
        ? jobs
        : task.kind === "work"
          ? [["complete", "完成处理"]]
          : [
              ["approve", task.kind === "accept" ? "验收通过" : "审批通过"],
              ["reject", "拒绝并结束"],
            ];
  return (
    <Card
      className="task"
      size="small"
      title={task.name}
      extra={<Tag color="processing">{labels[task.kind]}</Tag>}
    >
      <div className="row">
        <b>{task.owner}</b>
        <span className="muted">
          {t.claimed?.[task.node] === task.owner ? "已接单" : "待办理"}
        </span>
        {!mine && (
          <Button size="small" onClick={() => switchTo(task.owner)}>
            切换到{task.owner}视角
          </Button>
        )}
      </div>
      {task.kind === "script" && pinned && (
        <>
          <Alert
            type={record ? "warning" : "info"}
            title={
              pinned.name + " · " + pinned.language + " · v" + pinned.version
            }
            description={
              <>
                <div>
                  TARGET = {t.asset}
                  {pinned.needsInput &&
                    " · INPUT (" + task.input + ") = " + t.values[task.input]}
                </div>
                {record?.stage === "unknown"
                  ? "结果未知，请核对原尝试后确认。"
                  : (record ? "执行失败。" : "") + "仅模拟执行，不访问主机。"}
                <details>
                  <summary>查看固定版本源码</summary>
                  <pre className="run-output">{pinned.source}</pre>
                </details>
              </>
            }
          />
          {mine && nextAttempt <= 5 && record?.stage !== "unknown" && (
            <div className="row">
              模拟结果 · 第 {nextAttempt} 次
              <Select
                aria-label="模拟结果"
                value={result}
                onChange={setResult}
                disabled={busy}
                options={[
                  { value: "pass", label: "执行成功" },
                  { value: "fail", label: "执行失败" },
                  { value: "unknown", label: "结果未知" },
                ]}
              />
            </div>
          )}
        </>
      )}
      {task.kind === "job" && (
        <Alert
          type={record && record.stage !== "retry" ? "warning" : "info"}
          title={
            "模拟复检 #" +
            (record?.attempt || 1) +
            " · " +
            t.asset +
            " · " +
            task.input +
            " = " +
            t.values[task.input]
          }
          description={record?.summary || "等待模拟回传，无实际设备操作"}
        />
      )}
      <Input.TextArea
        disabled={busy}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
        placeholder="办理说明或催办原因（必填）"
        autoSize={{ minRows: 2, maxRows: 5 }}
      />
      <Space wrap>
        {mine &&
          actions.map(([name, label], i) => (
            <Button
              key={name}
              type={i ? "default" : "primary"}
              danger={name === "reject" || name === "stop"}
              disabled={!note.trim() || busy}
              onClick={() => action(name)}
            >
              {label}
            </Button>
          ))}
        {mine && actions.length === 1 && actions[0][0] === "stop" && (
          <Tag color="red">已达重试上限，请核实后终止交付</Tag>
        )}
        {mine && t.claimed?.[task.node] !== actor && (
          <Button
            disabled={!note.trim() || busy}
            onClick={() => action("claim")}
          >
            接单
          </Button>
        )}
        <Button
          disabled={!note.trim() || busy}
          onClick={() => action("remind")}
        >
          催办
        </Button>
      </Space>
      {mine && (
        <div>
          <Space.Compact>
            <Select
              disabled={busy}
              placeholder="选择转交人"
              style={{ width: 140 }}
              options={options(state.people.filter((p) => p !== actor))}
              value={to}
              onChange={setTo}
            />
            <Button
              onClick={() => action("transfer")}
              disabled={!to || !note.trim() || busy}
            >
              转交
            </Button>
          </Space.Compact>
        </div>
      )}
    </Card>
  );
}
export function Detail({ t }: { t: Ticket }) {
  const { state, open } = useDesk();
  const d = serving(state, t);
  return (
    <Drawer
      title={
        <Space wrap>
          <Type value={t.type} />
          {t.id}
          <Deadline t={t} />
        </Space>
      }
      open
      size={820}
      onClose={() => open("")}
    >
      <h2>{t.title}</h2>
      <p>
        {d.name} · v{d.version} · {t.asset} · {t.priority} · 申请人 {t.actor}
      </p>
      {t.closed && (
        <Alert
          type={t.status === "已交付" ? "success" : "warning"}
          title={t.status + " · " + date(t.closed)}
        />
      )}
      {t.scriptRuns?.length && (
        <Card
          size="small"
          title="脚本执行记录 · 模拟"
          style={{ marginTop: 12 }}
        >
          {t.scriptRuns
            .slice()
            .reverse()
            .map((run, i) => (
              <details key={run.runId} open={i === 0}>
                <summary>
                  <Tag
                    color={
                      { pass: "success", fail: "error", unknown: "warning" }[
                        run.result
                      ]
                    }
                  >
                    {
                      { pass: "成功", fail: "失败", unknown: "未知" }[
                        run.result
                      ]
                    }
                  </Tag>
                  {run.label} · 第 {run.attempt} 次 · {date(run.at)}
                </summary>
                <p>
                  {run.name} · {run.language} · v{run.version} · {run.actor} ·{" "}
                  {run.note}
                </p>
                <p>
                  TARGET = {run.target}
                  {run.field && " · INPUT (" + run.field + ") = " + run.input}
                </p>
                {run.resolvedBy && (
                  <p>
                    原结果未知 · {run.resolvedBy} 于 {date(run.resolvedAt)} 核对
                    · {run.resolution}
                  </p>
                )}
                {run.exitCode !== undefined && (
                  <pre className="run-output">
                    {"exit " +
                      run.exitCode +
                      " · " +
                      (run.exitCode === 0 ? "stdout" : "stderr") +
                      "\n" +
                      (run.stdout || run.stderr || "（无输出）")}
                  </pre>
                )}
              </details>
            ))}
        </Card>
      )}
      {Object.values(t.checks).some((job) => !job.script) && (
        <Card size="small" title="复检结果" style={{ marginTop: 12 }}>
          {Object.entries(t.checks)
            .filter(([, job]) => !job.script)
            .map(([node, job]) => (
              <p key={node}>
                {node} · 尝试 #{job.attempt} · {job.summary}
              </p>
            ))}
        </Card>
      )}
      {t.tasks.map((task) => (
        <Action key={task.id + task.owner} task={task} t={t} />
      ))}
      <Tabs
        items={[
          {
            key: "info",
            label: "工单信息",
            children: (
              <Descriptions
                size="small"
                bordered
                column={1}
                items={[
                  ...d.fields.map((f) => ({
                    key: "f_" + f.key,
                    label: f.label,
                    children: String(t.values[f.key] ?? "—"),
                  })),
                  {
                    key: "opened",
                    label: "创建时间",
                    children: date(t.created),
                  },
                  {
                    key: "sla",
                    label: "响应 / 解决截止",
                    children: date(t.respondBy) + " / " + date(t.due),
                  },
                  {
                    key: "first",
                    label: "首次响应",
                    children: date(t.responded),
                  },
                  ...(t.start
                    ? [
                        {
                          key: "win",
                          label: "变更窗口",
                          children:
                            date(t.start) +
                            " — " +
                            date(t.end) +
                            (t.risk ? " · 高风险" : " · 常规"),
                        },
                      ]
                    : []),
                  { key: "alert", label: "监控告警", children: t.alert || "—" },
                  {
                    key: "links",
                    label: "关联工单",
                    children: (
                      <Space wrap>
                        {state.tickets
                          .filter(
                            (other) =>
                              other.related === t.id || other.id === t.related,
                          )
                          .map((other) => (
                            <Button
                              key={other.id}
                              size="small"
                              onClick={() => open(other.id)}
                            >
                              {other.id}
                            </Button>
                          ))}
                      </Space>
                    ),
                  },
                  {
                    key: "instance",
                    label: "Activiti 实例",
                    children: t.instance + " · 部署 " + d.deployment,
                  },
                ]}
              />
            ),
          },
          {
            key: "flow",
            label: "流程进度",
            children: (
              <Suspense fallback="正在加载流程">
                <Path ticket={t} xml={d.xml} />
              </Suspense>
            ),
          },
          {
            key: "events",
            label: "操作记录 (" + t.events.length + ")",
            children: (
              <Timeline
                items={[...t.events].reverse().map((e) => ({
                  content: (
                    <>
                      <strong>{e.actor}</strong> ·{" "}
                      <span className="muted">{date(e.at)}</span>
                      <p>{e.note}</p>
                    </>
                  ),
                }))}
              />
            ),
          },
        ]}
      />
    </Drawer>
  );
}
