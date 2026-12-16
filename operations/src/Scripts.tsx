import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Drawer,
  Empty,
  Input,
  Popconfirm,
  Segmented,
  Select,
  Switch,
  Tag,
} from "antd";
import { CodeOutlined, PlusOutlined, SearchOutlined } from "@ant-design/icons";
import {
  active,
  date,
  useDesk,
  type ScriptItem,
  type ScriptDraft,
} from "./api";

const languages = ["Shell", "Python 3"] as const;
const blank: ScriptDraft = {
  name: "",
  language: "Shell",
  description: "",
  source: "",
  needsInput: false,
  output: "",
};
function same(a: ScriptDraft, b: ScriptDraft) {
  return (Object.keys(blank) as (keyof ScriptDraft)[]).every(
    (k) => a[k] === b[k],
  );
}

function Editor({ item, close }: { item?: ScriptItem; close: () => void }) {
  const { submit, busy, state } = useDesk();
  const [draft, set] = useState(item?.draft ?? blank);
  const [version, view] = useState(item?.archived ? item.versions.length : 0);
  const pinned = item?.versions[version - 1];
  const current = pinned ?? draft;
  const readonly = Boolean(pinned || item?.archived);
  const dirty = !same(draft, item?.draft ?? blank);
  const conflict =
    item &&
    state.scripts.find((s) => s.id === item.id)?.updated !== item.updated;
  const canSave = !conflict && !busy && draft.name.trim() !== "";
  function change(fields: Partial<ScriptDraft>) {
    set({ ...draft, ...fields });
  }
  function cancel() {
    if (!busy && (!dirty || confirm("放弃未保存的脚本更改？"))) close();
  }
  useEffect(() => {
    if (!dirty) return;
    function leave(e: BeforeUnloadEvent) {
      e.preventDefault();
    }
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [dirty]);
  function save(publish: boolean) {
    void submit(
      publish ? "script-publish" : "script-save",
      { id: item?.id, draft },
      close,
    );
  }
  return (
    <Drawer
      open
      size={650}
      title={item ? item.draft.name : "新建脚本"}
      onClose={cancel}
      footer={
        <div className="end">
          <Button disabled={busy} onClick={cancel}>
            关闭
          </Button>
          {!readonly && (
            <>
              <Button disabled={!canSave || !dirty} onClick={() => save(false)}>
                保存草稿
              </Button>
              <Button
                type="primary"
                disabled={
                  !canSave ||
                  !draft.source.trim() ||
                  (!draft.needsInput && draft.output.includes("{{INPUT}}"))
                }
                onClick={() => save(true)}
              >
                发布 v{(item?.versions.length ?? 0) + 1}
              </Button>
            </>
          )}
          {pinned && !item?.archived && (
            <Button
              type="primary"
              onClick={() => {
                if (dirty && !confirm("用此版本替换当前草稿中的更改？")) return;
                set({ ...pinned });
                view(0);
              }}
            >
              复制到草稿
            </Button>
          )}
        </div>
      }
    >
      <div className="fieldeditor" data-unsaved={dirty ? "yes" : "no"}>
        {conflict && (
          <Alert
            type="warning"
            title="脚本已被更新，请保留修改内容后重新打开"
          />
        )}
        {item && (
          <div className="row">
            <Select
              aria-label="查看脚本版本"
              className="grow"
              value={version}
              onChange={view}
              options={[
                { value: 0, label: "当前草稿" },
                ...item.versions
                  .map((v) => ({
                    value: v.version,
                    label:
                      "v" +
                      v.version +
                      " · " +
                      v.language +
                      " · " +
                      date(v.published),
                  }))
                  .reverse(),
              ]}
            />
            {pinned && <Tag>已发布 · 只读</Tag>}
          </div>
        )}
        <Alert
          type="info"
          showIcon
          title="仅模拟执行，脚本内容不会运行。请勿填写密钥或真实数据。"
        />
        <label>
          脚本名称
          <Input
            aria-label="脚本名称"
            placeholder="例如，文件系统健康检查"
            disabled={readonly || busy}
            value={current.name}
            maxLength={60}
            onChange={(e) => change({ name: e.target.value })}
          />
        </label>
        <label>
          用途说明
          <Input
            aria-label="用途说明"
            placeholder="说明用途和适用条件"
            disabled={readonly || busy}
            value={current.description}
            maxLength={300}
            onChange={(e) => change({ description: e.target.value })}
          />
        </label>
        <div className="row">
          <b className="grow">脚本内容</b>
          <Segmented
            disabled={readonly || busy}
            value={current.language}
            options={[...languages]}
            onChange={(language) => change({ language })}
          />
        </div>
        <Input.TextArea
          className="codebox"
          aria-label="脚本内容"
          spellCheck={false}
          readOnly={readonly || busy}
          value={current.source}
          rows={11}
          maxLength={64000}
          onChange={(e) => change({ source: e.target.value })}
        />
        <div className="row">
          <b className="grow">需要表单参数 INPUT</b>
          <Switch
            aria-label="需要表单参数"
            disabled={readonly || busy}
            checked={current.needsInput}
            onChange={(needsInput) => change({ needsInput })}
          />
        </div>
        <label>
          模拟成功输出
          <Input.TextArea
            rows={3}
            aria-label="模拟成功输出"
            readOnly={readonly || busy}
            value={current.output}
            maxLength={1000}
            onChange={(e) => change({ output: e.target.value })}
          />
        </label>
        <span className="muted">
          {
            "{{TARGET}} 代入工单配置项。启用 INPUT 后，{{INPUT}} 代入节点绑定的必填字段值。"
          }
        </span>
        {!current.needsInput && current.output.includes("{{INPUT}}") && (
          <Alert type="warning" title="发布前请启用 INPUT 或移除对应占位符" />
        )}
      </div>
    </Drawer>
  );
}

export function Scripts() {
  const { state, submit, busy } = useDesk();
  const [editor, edit] = useState<ScriptItem | null | undefined>();
  const [query, search] = useState("");
  const [language, filter] = useState("全部语言");
  const [mode, select] = useState("使用中");
  const bindings = useMemo(() => {
    const links = new Map<string, Set<string>>();
    const ns = "urn:mamre:itsm";
    for (const s of state.services) {
      const v = active(s);
      if (!v) continue;
      const doc = new DOMParser().parseFromString(v.xml, "application/xml");
      for (const task of Array.from(
        doc.getElementsByTagNameNS(
          "http://www.omg.org/spec/BPMN/20100524/MODEL",
          "userTask",
        ),
      )) {
        const id = task.getAttributeNS(ns, "scriptId");
        if (!id) continue;
        if (!links.has(id)) links.set(id, new Set());
        links
          .get(id)!
          .add(v.name + " · 脚本 v" + task.getAttributeNS(ns, "scriptVersion"));
      }
    }
    return links;
  }, [state.services]);
  const items = state.scripts
    .filter((s) => {
      const last = s.versions.at(-1);
      return (
        s.archived === (mode === "已归档") &&
        (language === "全部语言" ||
          s.draft.language === language ||
          last?.language === language) &&
        [s.draft.name, s.draft.description, last?.name, s.id].some((value) =>
          value?.toLowerCase().includes(query.trim().toLowerCase()),
        )
      );
    })
    .sort((a, b) => b.updated.localeCompare(a.updated));
  return (
    <>
      <div className="pagehead">
        <Segmented
          options={["使用中", "已归档"]}
          value={mode}
          onChange={select}
        />
        <Input
          allowClear
          style={{ width: 238 }}
          prefix={<SearchOutlined />}
          placeholder="搜索脚本名称或说明"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <Select
          aria-label="语言筛选"
          style={{ width: 130 }}
          value={language}
          options={["全部语言", ...languages].map((value) => ({
            value,
            label: value,
          }))}
          onChange={filter}
        />
        <div className="grow" />
        <Button
          icon={<PlusOutlined />}
          type="primary"
          onClick={() => edit(null)}
        >
          新建脚本
        </Button>
      </div>
      {!items.length && <Empty description="暂无匹配的脚本" />}
      <div className="catalog">
        {items.map((s) => {
          const v = s.versions.at(-1);
          return (
            <Card key={s.id}>
              <div className="row">
                <Tag color={s.draft.language === "Shell" ? "geekblue" : "cyan"}>
                  <CodeOutlined /> {s.draft.language}
                </Tag>
                {v && <Tag color="green">已发布 v{v.version}</Tag>}
                {(!v || !same(v, s.draft)) && <Tag color="orange">待发布</Tag>}
              </div>
              <h2>{s.draft.name}</h2>
              <p>{s.draft.description || "暂无说明"}</p>
              {v &&
                (s.draft.name !== v.name ||
                  s.draft.language !== v.language) && (
                  <p>
                    流程可选 · {v.name} · {v.language}
                  </p>
                )}
              <div className="muted" style={{ marginBottom: 16 }}>
                {bindings.has(s.id) ? (
                  <details>
                    <summary>查看受理中的引用</summary>
                    {[...bindings.get(s.id)!].map((text) => (
                      <div key={text}>{text}</div>
                    ))}
                  </details>
                ) : (
                  "暂无受理中的服务引用"
                )}
              </div>
              <div className="row">
                <span className="grow muted">{date(s.updated)} 更新</span>
                <Popconfirm
                  title={
                    s.archived
                      ? "恢复此脚本？"
                      : "归档后不能新发布引用此脚本的流程，已有流程仍可执行。"
                  }
                  okText="确认"
                  cancelText="取消"
                  onConfirm={() =>
                    submit("script-archive", {
                      id: s.id,
                      archived: !s.archived,
                    })
                  }
                >
                  <Button type="text" disabled={busy}>
                    {s.archived ? "恢复" : "归档"}
                  </Button>
                </Popconfirm>
                <Button onClick={() => edit(s)}>
                  {s.archived ? "查看版本" : "编辑与版本"}
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
      {editor !== undefined && (
        <Editor item={editor ?? undefined} close={() => edit(undefined)} />
      )}
    </>
  );
}
