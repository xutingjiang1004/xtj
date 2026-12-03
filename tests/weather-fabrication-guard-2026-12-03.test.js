'use strict';
// 2026-12-03：确定性反「天气瞎编」闸门单测。
// 软提示词两次被证伪（思考 low 下模型凭记忆编 22.3°C/湿度70%），改为输出侧硬拦截：
// 天气问题 + 零 grounding + 回复含气象数值 ⇒ 撤回替换。任一 grounding 为真即放行。
const test = require('node:test');
const assert = require('node:assert/strict');

const guard = require('../render-api/weather-fabrication-guard.js');
const fs = require('node:fs');

test('G1: 天气问题 + 零数据 + 具体温度 → 判定编造，应撤回', () => {
  const reply = '福州今天气温 22.3°C，湿度 70%，全天 16.5~27.1°C。';
  assert.equal(guard.shouldReplaceFabricatedWeather(reply, {
    isWeatherQuery: true,
    hasGrounding: false
  }), true);
});

test('G2: 有 grounding（服务端查到/调工具/搜索到）→ 一律放行，不误伤', () => {
  const reply = '福州今天气温 22.3°C，湿度 70%。';
  assert.equal(guard.shouldReplaceFabricatedWeather(reply, {
    isWeatherQuery: true,
    hasGrounding: true
  }), false);
});

test('G3: 非天气问题即使含温度数字 → 放行', () => {
  const reply = '水的沸点是 100°C，烤箱设 180 度。';
  assert.equal(guard.shouldReplaceFabricatedWeather(reply, {
    isWeatherQuery: false,
    hasGrounding: false
  }), false);
});

test('G4: 天气问题但回复无具体气象数值（如实说查不到）→ 放行', () => {
  const reply = '这次没能获取到实时天气数据，建议稍后重试或开启联网搜索。';
  assert.equal(guard.shouldReplaceFabricatedWeather(reply, {
    isWeatherQuery: true,
    hasGrounding: false
  }), false);
});

test('G5: 各类气象数值特征都能命中（湿度/降雨/风/紫外线/℃）', () => {
  const cases = [
    '气温 20℃',
    '湿度 70%',
    '降雨概率 80%',
    '东风 3 级',
    '风速 12.2km/h',
    '紫外线指数 5（中等）',
    '最高 28.5 度'
  ];
  for (const reply of cases) {
    assert.equal(guard.shouldReplaceFabricatedWeather(reply, {
      isWeatherQuery: true, hasGrounding: false
    }), true, '应命中: ' + reply);
  }
});

test('G6: 撤回文案本身不含气象数值，不会自我命中', () => {
  assert.equal(guard.WEATHER_VALUE_RE.test(guard.NO_DATA_TEXT), false);
});

test('G7: 闸门在 Responses 路径接线，且落库/写 done 之前', () => {
  const server = fs.readFileSync('render-api/server.js', 'utf8');
  const guardCall = server.indexOf('shouldReplaceFabricatedWeather(responsesContent');
  assert.ok(guardCall > -1, 'Responses 路径应接入闸门');
  const savePoint = server.indexOf('var _responsesSaveResult = await supabase.from', guardCall);
  const donePoint = server.indexOf("type: 'done'", guardCall);
  // 最近的落库点与 done 点都必须在闸门之后
  assert.ok(savePoint > guardCall, '闸门须在落库之前');
  assert.ok(donePoint > guardCall, '闸门须在写 done 之前');
});

test('G8: grounding 判定包含全部四路信号（天气/工具/搜索/内置来源）', () => {
  const server = fs.readFileSync('render-api/server.js', 'utf8');
  const seg = server.slice(server.indexOf('var _wGrounded'), server.indexOf('var _wGrounded') + 500);
  assert.match(seg, /weatherResult/, '含服务端天气结果');
  assert.match(seg, /responsesToolCallsInfo/, '含工具调用');
  assert.match(seg, /searchResultsCollected/, '含搜索结果');
  assert.match(seg, /seenSources/, '含内置 web_search 来源');
});

test('G9: 闸门 fail-open——自身异常不阻断回复链路', () => {
  const server = fs.readFileSync('render-api/server.js', 'utf8');
  const seg = server.slice(server.indexOf('catch (_wGuardErr)'), server.indexOf('catch (_wGuardErr)') + 200);
  assert.match(seg, /fail open|放行|不阻断|failed open/, '异常分支应 fail-open');
});
