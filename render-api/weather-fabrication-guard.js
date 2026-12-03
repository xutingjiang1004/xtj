'use strict';
/**
 * 确定性反「天气瞎编」闸门（2026-12-03）。
 *
 * 背景：服务端 queryWeather() 会主动查天气（Open-Meteo 主源 / wttr.in 备源），失败时
 * 返回 null。旧实现此时只在 messages 里注入一条「禁止编造」的 system 提示 —— 完全依赖
 * 模型自律。实测「自动」模式 + 思考 low 下模型直接无视，凭记忆报出 22.3°C / 湿度 70% /
 * 16.5~27.1°C 等具体数值（用户 2026-12-03 截图实证：第一条编造、第二条「调用工具 2 次」
 * 才给出中央气象台真实数据）。软提示词约束已被证伪两次。
 *
 * 本模块不依赖模型自律：只在
 *   ① 用户本轮是天气类问题
 *   ② 本轮没有任何真实数据落地（服务端未查到天气、模型未调工具、无联网搜索结果）
 *   ③ 模型回复里出现具体气象数值（温度/湿度/降雨概率/风速/紫外线等）
 * 三者同时成立时，判定为「凭记忆编造」，由调用方撤回并替换为如实提示。
 * 只要模型真的调用过工具、或服务端查到了真实天气、或有搜索结果，一律放行（不误伤
 * 正常的联网作答）。
 *
 * 纯函数、无副作用、可独立单测。
 */

// 用户本轮是否天气类问题（与 server.js 的 isWeatherQuery 判定保持同源语义，
// 这里额外覆盖「多少度 / 紫外线 / 空气质量 / 台风」等口语说法，供单测与兜底复用）。
var WEATHER_QUERY_RE = /天气|气温|温度|多少度|下雨|降雨|刮风|风速|湿度|穿什么|紫外线|空气质量|台风/i;

// 具体气象数值特征：命中任一即视为「报了数字」。
var WEATHER_VALUE_RE = new RegExp([
  '\\d+(?:\\.\\d+)?\\s*°\\s*[CF]',                                   // 22.3°C / 20 °C
  '\\d+(?:\\.\\d+)?\\s*℃',                                             // 22.3℃
  '\\d+(?:\\.\\d+)?\\s*[~～\\-]\\s*\\d+(?:\\.\\d+)?\\s*(?:°\\s*[CF]|℃|度)', // 16.5~27.1°C
  '(?:湿度|降雨概率|降水概率|阴雨概率)[^\\d%]{0,8}\\d+(?:\\.\\d+)?\\s*%',   // 湿度 70%
  '\\d+(?:\\.\\d+)?\\s*%\\s*(?:湿度|降雨|降水)',                       // 70% 湿度
  '风[^\\d]{0,6}\\d+(?:\\.\\d+)?\\s*(?:km\\s*\\/\\s*h|m\\s*\\/\\s*s|级)',      // 风 3km/h / 东风 3 级
  '\\d+(?:\\.\\d+)?\\s*(?:km\\s*\\/\\s*h|m\\s*\\/\\s*s)',                 // 3km/h
  '(?:紫外线|空气质量|AQI)[^\\d]{0,6}(?:\\d+|很强|较强|中等|较弱|很弱|优|良)', // 紫外线中等 / PM2.5 26
  '\\d+(?:\\.\\d+)?\\s*度(?:摄氏)?'                                    // 20 度 / 28.5度
].join('|'), 'i');

// 撤回后下发的如实文案。刻意不含任何具体气象数值，避免自我命中闸门。
var NO_DATA_TEXT = '这次没能获取到实时天气数据，我手上没有可信的温度、湿度等数值，不能凭记忆给你编一个。可以打开联网搜索再问我一次，或稍后重试。';

/**
 * 是否应把该回复判定为「编造天气数值」并撤回替换。
 * @param {string} reply 模型最终回复正文
 * @param {{isWeatherQuery:boolean, hasGrounding:boolean}} ctx 本轮上下文
 *   isWeatherQuery - 用户本轮是否天气类问题
 *   hasGrounding   - 本轮是否有任何真实数据（服务端天气结果 / 工具调用 / 搜索结果 / 内置联网）
 * @returns {boolean}
 */
function shouldReplaceFabricatedWeather(reply, ctx) {
  if (!ctx || ctx.isWeatherQuery !== true) return false;
  if (ctx.hasGrounding === true) return false;
  var s = String(reply == null ? '' : reply);
  if (!s) return false;
  return WEATHER_VALUE_RE.test(s);
}

module.exports = {
  WEATHER_QUERY_RE: WEATHER_QUERY_RE,
  WEATHER_VALUE_RE: WEATHER_VALUE_RE,
  NO_DATA_TEXT: NO_DATA_TEXT,
  shouldReplaceFabricatedWeather: shouldReplaceFabricatedWeather
};
