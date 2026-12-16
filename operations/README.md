# Mamre ITSM 运维工作台

本目录单独构建和运行，适合用合成数据演练值班、服务配置与流程交付。Java 端运行 **Activiti 8.8.2**，保存定义、实例、当前任务和历史。人员、资产、告警、作业回传均为模拟数据。演示身份可以任意切换，没有生产权限保护。请勿录入真实数据或开放给外部访问。

## 本机启动

使用 JDK 21、Maven 3.9、Node 22.22.1 和 npm 9.2。首次构建需能访问 npm、Maven Central 与 Activiti 的 Alfresco 仓库。切换到本目录执行以下命令。

```sh
npm ci
npm run check
mvn -B -ntp test
npx playwright install chromium
npm run test:e2e
npm start
```

[打开工作台](http://127.0.0.1:5195/)。Java 服务只绑定本机，使用 127.0.0.1，校验 Host 与 Origin。Ctrl+C 停止。默认 H2 文件在 runtime/desk.mv.db，刷新和重启保留记录。使用 `ITSM_DB=./runtime/review ITSM_PORT=5195 npm start` 复用评审库。要开始全新演练，指定新的库文件前缀，避免两个服务共用同一文件。数据库路径是受信任的本机启动配置。单元测试使用临时库，浏览器测试单独使用 target 下的库和 15295 端口。

## 走查顺序

1. 从「值班工作台」查找订单库磁盘健康预警，以林晨身份填写说明并完成换盘。切换至周宁，模拟复检。选“结果未知”时只能核对原尝试。检查需关注时可以重新复检或终止交付。复检合格后切至申请人验收。查看流程进度、办理记录、输入盘位和结论。
2. 在「监控告警」选择转故障单，补充影响范围。P1 走应急路径，其他优先级走一线。原告警保留工单链接。问题单可以关联故障单。
3. 在「配置项」查看已有窗口。进入「服务目录」选择生产配置变更，填写回退方案和时间。相同配置项、未结束的变更窗口重叠会被拒绝。高风险走主管审批。窗口仅检查冲突，不对实际执行时刻作调度。
4. 选择「应用版本发布」。测试验证与回退方案核对各有一个待办，完成一项不会放行。两项完成后办理发布和业务验收。审批或验收拒绝会终止整个实例。
5. 在[流程设计](http://127.0.0.1:5195/#studio)新建服务或复制示例。编辑说明、字段与流程。使用用户任务配置人工、审批、模拟复检、验收及办理人。选中排他网关的出线配置条件。校验后发布，首次自动受理，后续在受理版本页单独切换。停用不影响已有实例。模板只按草稿发布，不自动迁移旧单。
6. 在 SLA 策略修改响应与解决分钟数。以新旧工单核对截止时间。计时采用自然时间，接单或首次实质动作记录响应，转交和催办不计响应。运营分析按当前工单汇总，点击类型进入队列。

## 执行契约

前端通过 src/api.ts 访问同源 /api/v1。GET /state 返回合成集合及全局 revision。前端在本地筛选、按创建时间或优先级等排序、分页。演练规模使用单进程、单库、串行写和整份快照。POST 使用 application/json，最多 600000 字节。以 {data,requestId} 返回结果，错误用 {error,requestId}，冲突 409、输入错误 422。对失败或网络中断，先刷新核实，避免重复提交。

| POST 路径 | 主要字段与结果 |
| --- | --- |
| /save、/validate、/publish | draft 含 name、type、description、fields、xml。保存/发布另含 key、revision。校验无写入。发布编译并部署，返回服务 key |
| /bind | key、version、revision。0 关闭新受理，其他值选择已发布版本 |
| /create | revision、actor、key、version、asset、title、priority、values，可选 related 和 alert。变更另需 start、end 的 ISO 时间及可选 risk。返回工单号 |
| /act | revision、actor、id、task、note、action，转交附 to，作业附 attempt。任务归属和活动状态在服务端核对，返回工单号 |
| /sla | revision、priority、response、resolve。分钟为整数，1 ≤ response < resolve ≤ 43200 |

命令包含 claim、transfer、remind、complete、approve、reject。复检使用 pass、attention、fail、unknown、confirmPass、confirmAttention、confirmFail、retry、stop，最多五次尝试。活动任务来自 Activiti TaskService。操作与工单快照共用引擎事务，完成后通过历史结束节点确认交付。操作日志用于演练，不承担审计证明。

### BPMN 2.0 范围

- 支持单进程 BPMN XML 和可编辑 DI 布局。开始、结束、用户任务、顺序流、排他网关、成对并行分支和汇聚。最多 60 节点、100 条边、20 个业务字段。每条路径都必须经过任务。并行分支由一项或多项线性任务组成，暂不支持循环、嵌套并行、定时器和子流程。
- 桌面编辑器以 bpmn-js 读写模型，保留 [bpmn.io 许可](https://bpmn.io/license/) 要求的可见标识。导入外部文件需有图形布局，任务需在属性面板补齐 ops:kind、ops:owner，复检需 ops:input 对应必填字段。XML 不包含完整申请表，需另外配置表单。排他条件仅允许 urgent、production 和 highRisk 三个预设布尔变量，另一出口为默认路径。
- 原图用于编辑与回看。服务端限定元素和表达式，禁用 DTD，再编译为引擎执行模型。用户任务的实际办理人由 Activiti 绑定。审批、验收和模拟作业采用受控用户任务。拒绝或终止由应用结束实例，无脚本解释器、SSH、外部 API、真实作业、邮件或 IM。
- 参考 [Ferry](https://github.com/lanyulei/ferry) 的多视图、催办转交与编排，[嘉为 ITSM](https://www.canway.net/ITSM/1055.html) 的服务台、事件联动和变更场景，[Activiti 文档](https://www.activiti.org/userguide/) 的网关语义及 [BPMN 规范](https://www.omg.org/spec/BPMN/2.0.2/)。沿用项目记录的 Ant Design Pro 布局与 Ant Design 表格。官方在线预览未返回可读取的正文，界面查验使用本项目的 Playwright 结果。

## 上线前必须完成的验证

当前仅供本机演练。真实上线前需接入 SSO、服务端授权与范围隔离，建立审计、脱敏及保留策略。将单行快照改为可分页、有独立并发控制和命令幂等的持久模型，验证数据库迁移、灾备恢复、多实例与容量。接入真实 CMDB、告警、通知和 Jobs 时需要凭据隔离、可信回执、去重、超时核对和故障演练。还需检查依赖与部署安全、传输保护、可观测性、值班升级与回退。上述能力未在 Mock 环境验收。
