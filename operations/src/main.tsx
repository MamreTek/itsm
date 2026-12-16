import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import {
  App,
  Alert,
  Avatar,
  Button,
  ConfigProvider,
  Drawer,
  Menu,
  Select,
  Space,
  Spin,
  Tag,
  Tooltip,
} from "antd";
import zhCN from "antd/locale/zh_CN";
import {
  ApartmentOutlined,
  AppstoreOutlined,
  BellOutlined,
  ClockCircleOutlined,
  CodeOutlined,
  DashboardOutlined,
  MenuOutlined,
  PlusOutlined,
  ReloadOutlined,
  DeploymentUnitOutlined,
  CloudServerOutlined,
} from "@ant-design/icons";
import {
  Context,
  request,
  active,
  type Alarm,
  type Service,
  type State,
  type Desk,
} from "./api";
import { Queue, Catalog, Alerts, Assets, Sla, Reports } from "./Queue";
import { Detail, Intake } from "./Ticket";
import { Scripts } from "./Scripts";
const Studio = lazy(() =>
  import("./Studio").then((m) => ({ default: m.Studio })),
);
import "./style.css";

const menus = [
  { key: "queue", label: "值班工作台", icon: <DashboardOutlined /> },
  { key: "catalog", label: "服务目录", icon: <AppstoreOutlined /> },
  { key: "alerts", label: "监控告警", icon: <BellOutlined /> },
  { key: "assets", label: "配置项", icon: <CloudServerOutlined /> },
  { key: "reports", label: "运营分析", icon: <ApartmentOutlined /> },
  { key: "studio", label: "流程设计", icon: <DeploymentUnitOutlined /> },
  { key: "scripts", label: "脚本管理", icon: <CodeOutlined /> },
  { key: "sla", label: "SLA 策略", icon: <ClockCircleOutlined /> },
];
function Shell() {
  const [state, set] = useState<State>();
  const [busy, setBusy] = useState(false),
    lock = useRef(false);
  const [error, fail] = useState(""),
    [now, tick] = useState(Date.now);
  const [actor, switchTo] = useState("林晨"),
    [nav, show] = useState(false);
  const [route, routeTo] = useState(location.hash.slice(1) || "queue");
  const [id, open] = useState(""),
    [input, setInput] = useState<{ s: Service; a?: Alarm }>();
  const { message } = App.useApp();
  async function load() {
    try {
      set(await request<State>());
      fail("");
      tick(Date.now());
      return true;
    } catch {
      fail("数据读取失败。请检查本机 Activiti 服务，再刷新核对操作结果。");
      return false;
    }
  }
  useEffect(() => {
    void load();
    const timer = setInterval(() => tick(Date.now()), 15000);
    let last = location.hash.slice(1) || "queue";
    const onRoute = () => {
      if (
        document.querySelector('[data-unsaved="yes"]') &&
        !confirm("草稿有未保存的修改，确定离开？")
      ) {
        history.replaceState(null, "", "#" + last);
        return;
      }
      last = location.hash.slice(1) || "queue";
      routeTo(location.hash.slice(1) || "queue");
      show(false);
      open("");
      setInput(undefined);
    };
    window.addEventListener("hashchange", onRoute);
    return () => {
      clearInterval(timer);
      window.removeEventListener("hashchange", onRoute);
    };
  }, []);
  const [key, param] = route.split("/");
  function go(s: string) {
    location.hash = s;
    show(false);
  }
  const submit: Desk["submit"] = async (cmd, b, done) => {
    if (lock.current || !state) return;
    lock.current = true;
    setBusy(true);
    try {
      const result = await request<string>(cmd, {
        revision: state.revision,
        actor,
        ...b,
      });
      if (cmd === "validate") {
        message.success("校验通过，可以发布");
        return;
      }
      if (await load()) {
        done?.(result);
        message.success(
          cmd === "publish"
            ? "已部署到 Activiti，请核对目录受理版本"
            : "已更新",
        );
      }
    } catch (e) {
      message.error(
        e instanceof Error ? e.message : "请求失败，请核对后重试",
        5,
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const ticket = state?.tickets.find((t) => t.id === id);
  const items = [
    { type: "group" as const, label: "运维服务", children: menus.slice(0, 5) },
    { type: "group" as const, label: "服务配置", children: menus.slice(5) },
  ];
  const menu = (
    <Menu
      items={items}
      mode="inline"
      selectedKeys={[key]}
      onClick={({ key }) => go(key)}
    />
  );
  const title = menus.find((m) => m.key === key)?.label || "值班工作台";
  return (
    <>
      <header>
        <Button
          className="mobile"
          type="text"
          aria-label="菜单"
          icon={<MenuOutlined />}
          onClick={() => show(true)}
        />
        <a className="brand" href="#queue">
          <span className="brandmark">
            <DeploymentUnitOutlined />
          </span>
          Mamre ITSM
        </a>
        <span className="crumb desktop">运维中心 / {title}</span>
        <div className="grow" />
        <Tooltip title="仅供本机演练，数据保存在本机。角色切换无真实权限保护，请勿录入敏感信息。">
          <Tag color="gold">模拟数据</Tag>
        </Tooltip>
        <Button
          type="text"
          aria-label="刷新"
          disabled={busy}
          icon={<ReloadOutlined />}
          onClick={() => void load()}
        />
        <Avatar
          className="desktop"
          style={{ background: "#e7f0ff", color: "#225bcc" }}
        >
          {actor[0]}
        </Avatar>
        <Select
          aria-label="演示视角"
          variant="borderless"
          value={actor}
          onChange={switchTo}
          options={state?.people.map((value, i) => ({
            label: value + " · " + ["值班", "平台", "质量", "主管"][i],
            value,
          }))}
        />
      </header>
      <aside>
        {menu}
        <div className="engine">
          Activiti 8.8.2 <br />
          本地演练 · 无权限保护
        </div>
      </aside>
      <Drawer
        title="Mamre ITSM"
        placement="left"
        open={nav}
        onClose={() => show(false)}
        size={230}
      >
        {menu}
      </Drawer>
      <main>
        {error && (
          <Alert
            type="error"
            title={error}
            action={<Button onClick={() => void load()}>刷新</Button>}
          />
        )}
        {!state && !error && <Spin fullscreen />}
        {state && (
          <Context.Provider
            value={{
              state,
              actor,
              now,
              switchTo,
              submit,
              busy,
              go,
              open,
              intake: (s, a) => setInput({ s, a }),
            }}
          >
            <div className="pagehead">
              <div>
                <h1>{title}</h1>
                <span className="muted">
                  {
                    (
                      {
                        queue: "跟进待办、响应时限与服务交付",
                        studio: "编辑服务表单与 BPMN 2.0 流程，发布至 Activiti",
                        alerts: "从监控事件发起故障单，跟踪恢复进度",
                        assets: "查看模拟资源、运行环境及关联工单",
                        catalog: "根据当前受理版本发起内部工单",
                        reports: "按工单实时汇总，点击分类查看明细",
                        scripts:
                          "维护 Shell 和 Python 3 脚本，供流程节点按版本调用",
                        sla: "按自然时间计时，修改只影响新工单",
                      } as Record<string, string>
                    )[key]
                  }
                </span>
              </div>
              {key === "queue" && (
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={() => go("catalog")}
                >
                  新建工单
                </Button>
              )}
              {key === "catalog" && (
                <Button onClick={() => go("studio")}>管理服务</Button>
              )}
            </div>
            {key === "studio" ? (
              <Suspense fallback={<Spin />}>
                <Studio key={param} selected={param} />
              </Suspense>
            ) : key === "catalog" ? (
              <Catalog />
            ) : key === "alerts" ? (
              <Alerts />
            ) : key === "assets" ? (
              <Assets />
            ) : key === "scripts" ? (
              <Scripts />
            ) : key === "sla" ? (
              <Sla />
            ) : key === "reports" ? (
              <Reports />
            ) : (
              <Queue
                key={param}
                initial={param ? decodeURIComponent(param) : ""}
              />
            )}
            {ticket && <Detail key={id} t={ticket} />}
            {input && active(input.s) && (
              <Intake
                s={input.s}
                alarm={input.a}
                close={() => setInput(undefined)}
              />
            )}
          </Context.Provider>
        )}
        <footer>
          <Space wrap>本机演练 · 仅使用模拟数据，无真实权限保护</Space>
        </footer>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <ConfigProvider
    button={{ autoInsertSpace: false }}
    locale={zhCN}
    theme={{
      token: {
        colorPrimary: "#245fdb",
        colorText: "#1c2d48",
        fontSize: 14,
        borderRadius: 6,
        colorBorderSecondary: "#e8edf4",
      },
      components: {
        Table: { headerBg: "#f7f9fc", headerColor: "#53617a" },
        Menu: { itemHeight: 42, itemSelectedBg: "#eaf2ff" },
      },
    }}
  >
    <App message={{ top: 12, maxCount: 1, duration: 2 }}>
      <Shell />
    </App>
  </ConfigProvider>,
);
