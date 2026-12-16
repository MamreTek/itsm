import { createContext, useContext } from "react";
export type Field = {
  key: string;
  label: string;
  kind: string;
  required: boolean;
  options: string;
};
export type Draft = {
  name: string;
  type: string;
  description: string;
  xml: string;
  fields: Field[];
};
export type Version = Draft & {
  version: number;
  deployment: string;
  published: string;
};
export type Service = {
  key: string;
  active: number;
  draft: Draft;
  versions: Version[];
};
export type Task = {
  id: string;
  node: string;
  name: string;
  owner: string;
  kind: string;
  input: string;
};
export type Ticket = {
  id: string;
  actor: string;
  title: string;
  asset: string;
  priority: string;
  status: string;
  type: string;
  key: string;
  version: number;
  created: string;
  due: string;
  respondBy: string;
  responded?: string;
  closed?: string;
  related: string;
  alert: string;
  instance: string;
  risk: boolean;
  start?: string;
  end?: string;
  tasks: Task[];
  values: Record<string, string>;
  events: { at: string; actor: string; node: string; note: string }[];
  claimed?: Record<string, string>;
  checks: Record<string, { stage: string; attempt: number; summary: string }>;
};
export type Alarm = {
  id: string;
  asset: string;
  title: string;
  priority: string;
  ticket?: string;
};
export type State = {
  revision: number;
  people: string[];
  assets: string[];
  tickets: Ticket[];
  services: Service[];
  alerts: Alarm[];
  sla: Record<string, { response: number; resolve: number }>;
};
export const priorities = ["P1", "P2", "P3", "P4"];
export const types = ["事件", "请求", "问题", "变更", "发布"];
export const labels: Record<string, string> = {
  work: "人工处理",
  approval: "审批",
  job: "模拟复检",
  accept: "业务验收",
};
export const options = (values: string[]) =>
  values.map((value) => ({ value, label: value }));
export function date(s?: string) {
  if (!s) return "—";
  return new Date(s).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
export const overdue = (t: Ticket, now: number) =>
  !t.closed && now > Date.parse(t.responded ? t.due : t.respondBy);
export const active = (s: Service) => s.versions[s.active - 1];
export const serving = (s: State, t: Ticket) =>
  s.services.find((v) => v.key === t.key)!.versions[t.version - 1];
export async function request<T>(action = "state", body?: object): Promise<T> {
  const res = await fetch("/api/v1/" + action, {
    signal: AbortSignal.timeout(15000),
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const answer = await res.json();
  if (!res.ok)
    throw Error(
      (answer.error || "请求失败") + " · " + answer.requestId?.slice(0, 8),
    );
  return answer.data;
}
export type Desk = {
  state: State;
  actor: string;
  now: number;
  switchTo: (actor: string) => void;
  busy: boolean;
  submit: (
    cmd: string,
    body: object,
    callback?: (id: string) => void,
  ) => Promise<void>;
  open: (id: string) => void;
  intake: (s: Service, a?: Alarm) => void;
  go: (dest: string) => void;
};
export const Context = createContext<Desk | null>(null);
export const useDesk = () => useContext(Context)!;
