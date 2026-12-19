// 工作模式 · 代码沙箱与新增工具 契约测试
// 覆盖：run_code 沙箱隔离性、process_json、encode_decode、date_calc、text_stats
// 目标：确保沙箱不可逃逸（无 process/require/global/Buffer/fetch），且有超时保护。
//
// ★ 2026-09-14 架构调整：
//   沙箱实现已从 server.js 迁移到 render-api/sandbox.js（isolated-vm 强隔离 +
//   vm 降级）。本测试改为直接消费 sandbox 模块的公开接口，不再从 server.js
//   抽取函数体 —— 这样测试与实现的耦合点从"源码文本"变为"行为契约"，更稳定。
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const taskPolicySrc = fs.readFileSync(path.join(__dirname, '..', 'render-api', 'ai-task-policy.js'), 'utf8');
const serverSrc = fs.readFileSync(path.join(__dirname, '..', 'render-api', 'server.js'), 'utf8');
const sandbox = require(path.join(__dirname, '..', 'render-api', 'sandbox.js'));

// 沙箱执行入口（与生产代码同源）
function runInSandbox(code, input) {
  return sandbox.runInSandbox(code, input);
}

test('工具定义：AI_TOOLS 含 run_code / process_json / encode_decode / date_calc / text_stats', () => {
  ['run_code', 'process_json', 'encode_decode', 'date_calc', 'text_stats'].forEach((n) => {
    assert.match(serverSrc, new RegExp("name: '" + n + "'"), '缺少工具定义: ' + n);
    assert.match(serverSrc, new RegExp("case '" + n + "'"), '缺少执行分支: ' + n);
  });
});

test('沙箱：正常数据计算可用', () => {
  const r1 = runInSandbox('var a=[3,1,2,5,4]; a.sort(function(x,y){return x-y}); return a[Math.floor(a.length/2)];');
  assert.equal(String(r1).trim(), '3');
  const r2 = runInSandbox('return {sum: [1,2,3].reduce(function(a,b){return a+b},0)};');
  assert.match(r2, /"sum": 6/);
  const r3 = runInSandbox('return input.x * 2;', { x: 21 });
  assert.equal(String(r3).trim(), '42');
});

test('沙箱：console.log 输出被采集', () => {
  const r = runInSandbox('console.log("hello", 1+1);');
  assert.match(r, /hello 2/);
});

test('沙箱：禁止逃逸到 process / require / global / Buffer / fetch', () => {
  // 说明：isolated-vm 是独立 V8 堆，globalThis 作为语言内置对象始终存在，
  // 因此不断言 "typeof globalThis === undefined"（那在真隔离里不可能成立）。
  // 真正要保证的是：这些宿主能力**不可达**（包括经 globalThis 绕道）。
  const probes = ['process', 'require', 'global', 'Buffer', 'fetch', 'module'];
  probes.forEach((p) => {
    const r = runInSandbox('return typeof ' + p + ';');
    assert.equal(String(r).trim(), 'undefined', p + ' 必须不可用，实际: ' + r);
  });
  // globalThis 本身存在，但不得暴露任何宿主能力
  ['process', 'require', 'module'].forEach((p) => {
    const r = runInSandbox('return typeof globalThis.' + p + ';');
    assert.equal(String(r).trim(), 'undefined', 'globalThis.' + p + ' 必须不可用，实际: ' + r);
  });
});

test('沙箱：Function 构造器无法用于逃逸', () => {
  // 说明：isolated-vm 下 new Function 是合法的 JS 语言能力（可用于动态计算），
  // 必须保留；要封堵的是"用它去拿宿主能力"。旧 vm 沙箱靠整体封杀 Function
  // 来防御，属于语言级阉割；新沙箱靠堆隔离，防御更彻底且不牺牲可用性。
  const escapes = [
    'new Function("return process")()',
    'new Function("return require")()',
    '(function(){}).constructor("return process")()',
    '(function(){}).constructor("return this.process")()',
  ];
  escapes.forEach((expr, i) => {
    const r = String(runInSandbox('try { return typeof (' + expr + '); } catch(e) { return "blocked"; }')).trim();
    // 防御成功有两种表现：
    //   - "blocked"      ：直接抛错（process 未定义）
    //   - "undefined"    ：拿到了值但类型是 undefined（未触达宿主能力）
    // 只要不是 function/object，就说明没能拿到真实的宿主对象。
    assert.ok(
      r === 'blocked' || r === 'undefined',
      '逃逸手法 #' + (i + 1) + ' 可能触达宿主能力，实际返回类型: ' + r
    );
  });
  // 正常计算能力应保留
  const ok = runInSandbox('return new Function("a","b","return a+b")(1,2);');
  assert.equal(String(ok).trim(), '3', 'Function 的合法计算能力被误伤');
});

test('沙箱：原型链逃逸被封堵（constructor.constructor 取 process）', () => {
  const r = runInSandbox(
    'try { return typeof (function(){}).constructor("return process")(); } catch(e) { return "blocked"; }'
  );
  assert.ok(/blocked/.test(r), '原型链逃逸未被封堵，实际: ' + r);
});

test('沙箱：死循环被超时中断', () => {
  assert.throws(() => runInSandbox('while(true){}'), /timed out|timeout/i, '死循环未被超时中断');
});

test('沙箱：超长代码被拒绝', () => {
  const longCode = 'var a=1;'.repeat(4000);
  assert.throws(() => runInSandbox(longCode), /过长/, '超长代码未被拒绝');
});

test('沙箱：server.js 已委派到 sandbox 模块且保留安全说明', () => {
  // server.js 不再自带实现，改为委派
  assert.match(serverSrc, /require\('\.\/sandbox'\)/, '未引入 sandbox 模块');
  assert.match(serverSrc, /sandboxModule\.runInSandbox/, 'runInSandbox 未委派');
  // 安全设计说明必须保留（便于后续维护者理解边界）
  assert.match(serverSrc, /代码沙箱/);
  assert.match(serverSrc, /20000/);
  // 旧的内联 vm 沙箱实现应已移除
  assert.ok(!/vm\.createContext\(sandbox\)/.test(serverSrc), '旧的 vm 沙箱实现未清理');
});

test('沙箱：实现内部保留关键安全护栏', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'render-api', 'sandbox.js'), 'utf8');
  assert.match(src, /memoryLimit/, '缺少内存上限');
  assert.match(src, /MAX_CODE_LEN\s*=\s*20000/, '缺少代码长度上限');
  // isolated-vm 路径：硬超时
  assert.match(src, /timeout:\s*timeout/, '缺少硬超时');
  // ★ 2026-09-26 审计 P0-1：vm 降级路径已整体移除，改为 fail-closed。
  assert.ok(!/function runInVmFallback/.test(src), 'vm 降级实现应已删除');
  assert.ok(!/vm\.createContext/.test(src), '不应再使用 vm.createContext');
  assert.match(src, /sandboxUnavailableError/, '缺少沙箱不可用错误（fail-closed 必需）');
  assert.match(src, /if \(!ivm\) throw sandboxUnavailableError\(\);/, 'ivm 缺失时未 fail-closed');
});

test('工作模式：system prompt 注入含工作模式指令与沙箱提示', () => {
  assert.match(taskPolicySrc, /【普通聊天工具能力】/);
  assert.match(taskPolicySrc, /run_code（在强隔离沙箱里跑 JavaScript/);
  assert.match(serverSrc, /aiTaskPolicy\.forRequest\(/); // the shared policy is injected per request; work mode is never routed, so it always gets the full text
  assert.equal((taskPolicySrc.match(/【普通聊天工具能力】/g) || []).length, 1);
  assert.ok((serverSrc.match(/var corePrompt = buildAiCorePrompt\(config\)/g) || []).length >= 3);
});

test('工具定义：AI_TOOLS 含 read_document / make_file / web_extract / task_plan', () => {
  ['read_document', 'make_file', 'web_extract', 'task_plan'].forEach((n) => {
    assert.match(serverSrc, new RegExp("name: '" + n + "'"), '缺少工具定义: ' + n);
    assert.match(serverSrc, new RegExp("case '" + n + "'"), '缺少执行分支: ' + n);
  });
});

test('工作模式：prompt 明确提示文档/文件/网页/计划四类新工具', () => {
  // 提示必须与实际格式边界一致，不能继续要求曾经误报的 TXT / 多工作表能力。
  assert.match(taskPolicySrc, /read_document（支持 PDF \/ DOCX \/ XLSX \/ XLS \/ CSV 直链/);
  assert.match(taskPolicySrc, /make_file（生成 CSV 或单工作表 Excel/);
  assert.match(taskPolicySrc, /format 仅支持 csv \/ xlsx，不支持 TXT 或多工作表/);
  assert.match(taskPolicySrc, /read_web_page \/ web_extract（能抓网页正文/);
  assert.match(taskPolicySrc, /task_plan 列出带状态的计划看板/);
});

test('前端：工具中文名映射覆盖新增工具', () => {
  const jsSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'ai-agent.js'), 'utf8');
  // ★ 2026-09-28（方案 D）：原先断言"每个名字出现 ≥2 次"，那是在钉住
  //   **两份重复 nameMap** 这个缺陷本身。现已收敛为单一 TOOL_LABELS，
  //   断言改为：统一映射必须覆盖全部工具，且两处调用点都走它。
  ['read_document', 'make_file', 'web_extract', 'task_plan', 'run_code', 'search_social'].forEach((n) => {
    const cnt = (jsSrc.match(new RegExp(n + ":\\s*'", 'g')) || []).length;
    assert.ok(cnt >= 1, `工具 ${n} 必须在统一映射表 TOOL_LABELS 中有中文名，实际出现 ${cnt} 次`);
  });
  // 映射表只能有一份：重复会让同一工具在"调用中"与"已完成"显示成两个名字
  const defs = (jsSrc.match(/var TOOL_LABELS\s*=\s*\{/g) || []).length;
  assert.equal(defs, 1, `TOOL_LABELS 必须只定义一次，实际 ${defs} 次`);
  // 两个渲染点（tool_calls / tool_result）都必须经 toolLabel 取值
  const calls = (jsSrc.match(/toolLabel\(/g) || []).length;
  assert.ok(calls >= 3, `toolLabel 调用点不足（${calls}）：定义 + tool_calls + tool_result 至少 3 处`);
});

test('前端：make_file / task_plan 卡片有渲染分支', () => {
  const jsSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'ai-agent.js'), 'utf8');
  assert.match(jsSrc, /type === 'make_file'/);
  assert.match(jsSrc, /type === 'task_plan'/);
});

test('工作模式：工具轮数统一为 10 且保留硬上限', () => {
  // 2026-12-06：普通聊天轮数从 4 放宽到 NORMAL_CHAT_MAX_TOOL_ROUNDS（12），
  // 与工作模式的 MAX_TOOL_ROUNDS（24）一起仍受 callDeepSeek 内的硬上限约束。
  assert.match(serverSrc, /max_tool_rounds: workModeEnabled \? aiTaskPolicy\.MAX_TOOL_ROUNDS : aiTaskPolicy\.NORMAL_CHAT_MAX_TOOL_ROUNDS/);
  assert.match(serverSrc, /Math\.min\(Math\.max\(parseInt\(options && options\.max_tool_rounds\) \|\| 4, 1\), aiTaskPolicy\.MAX_TOOL_ROUNDS\)/);
});

test('工作模式：绕过关键词意图预判', () => {
  // ★ 2026-09-21：去掉 !useThinking 限制——工作模式 + 思考也不允许"零工具裸跑"，
  //   否则模型只能在正文里输出 DSML 协议文本假装调用（截图实证的 P0）。
  assert.match(serverSrc, /apiBody\.tools = workModeEnabled \? aiToolsForWorkMode\(\) : aiToolsForSearch\(/);
});
