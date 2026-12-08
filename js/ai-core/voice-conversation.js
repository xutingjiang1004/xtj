(function (global) {
  'use strict';
  var core = global.XtjAiCore = global.XtjAiCore || {};
  function speechText(value) {
    var fence=null,lines=[];
    String(value||'').split(/\r?\n/).forEach(function(line){
      var marker=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if(fence){if(marker&&marker[1][0]===fence.marker&&marker[1].length>=fence.length&&!marker[2].trim())fence=null;return;}
      if(marker&&(marker[1][0]==='~'||marker[2].indexOf('`')<0)){fence={marker:marker[1][0],length:marker[1].length};lines.push('（代码片段）');return;}
      lines.push(line);
    });
    // Strip paired Markdown markers, not meaningful characters in formulas,
    // comparisons or identifiers such as C#. Read operators rather than joining
    // their operands into a different number.
    return lines.join('\n').replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, '链接')
      .replace(/^ {0,3}#{1,6}[ \t]+/gm, '').replace(/^ {0,3}(?:>[ \t]+)+/gm, '')
      .replace(/^\s{0,3}(?:[-+*]|\d+[.)])[ \t]+/gm, '')
      .replace(/\*\*([^*\n]+)\*\*|__([^_\n]+)__/g, function(_,stars,underscores){return stars||underscores;})
      .replace(/(^|[\s（(])([*_])([^\s*_][^\n]*?\S|[^\s*_])\2(?=$|[\s，。！？,.!?）)])/g, '$1$3')
      .replace(/`+([^`\n]+)`+/g, '$1')
      .replace(/([\w\u3400-\u9fff）)])\s*\*\s*(?=[\w\u3400-\u9fff（(])/g, '$1 乘以 ')
      .replace(/>=/g, ' 大于等于 ').replace(/<=/g, ' 小于等于 ').replace(/!=/g, ' 不等于 ')
      .replace(/>/g, ' 大于 ').replace(/</g, ' 小于 ').trim();
  }
  function create(options) {
    // ★ 2026-12-08（审计 02 M11）：语音对话开关持久化到 localStorage（与
    //   “发送前确认”/音色同口径），面板重开时读回。此前 enabled 只是 create()
    //   内的局部变量、初始 false，每次重开面板都要重新开。
    var VOICE_ENABLED_KEY = 'xtj_ai_voice_enabled';
    function readVoiceEnabled() {
      try { return global.localStorage && global.localStorage.getItem(VOICE_ENABLED_KEY) === '1'; } catch (_) { return false; }
    }
    function writeVoiceEnabled(value) {
      try { if (global.localStorage) global.localStorage.setItem(VOICE_ENABLED_KEY, value ? '1' : '0'); } catch (_) {}
    }
    var enabled = readVoiceEnabled(), disposed = false, seq = 0, speechSeq = 0, recognition = null, recorder = null, media = null;
    var decodeAbort = null, recordTimer = null, listening = false, speaking = false, utterance = null;
    // ★ 2026-11-14（DeepSeek 语音）：服务端朗读用的音频对象与中断句柄；
    //   永久不可用（未配置）走 ttsUnavailable，临时错误（5xx/429/网络）走短冷却。
    var ttsAudio = null, ttsAbort = null, ttsUnavailable = false, ttsUnavailableUntil = 0, ttsUrl = '';
    var owner = options.owner(), lastTranscript = '', finalTranscript = '', baseText = '';
    var systemDictationFailed = false;
    // 提前问一次服务端识别是否可用，点麦克风时直接用结果。
    try { if (global.XTJVoiceTranscription && global.XTJVoiceTranscription.serverAvailable && global.currentUser) global.XTJVoiceTranscription.serverAvailable().catch(function () {}); } catch (_) {}
    function current(token) { return !disposed && seq === token && options.current(owner); }
    function state(label,stage,progress) { options.onState({enabled:enabled,listening:listening,speaking:speaking,stage:stage||(speaking?'speaking':(utterance||ttsAbort)?'speech_wait':listening?'listening':'idle'),progress:progress===undefined?null:progress,label:label || (speaking?'正在朗读，点击麦克风可打断并提问':(utterance||ttsAbort)?'正在准备朗读，点击麦克风可打断':'')}); }
    function releaseMedia() {
      clearTimeout(recordTimer); recordTimer = null;
      if (media) media.getTracks().forEach(function(track) { track.stop(); }); media = null;
    }
    function stopSpeech() {
      speechSeq++;
      speaking = false;
      if (utterance) utterance.onstart = utterance.onend = utterance.onerror = null;
      utterance = null;
      // 服务端朗读：中断请求、停止播放并释放对象 URL
      try { if (ttsAbort) ttsAbort.abort(); } catch (_) {}
      ttsAbort = null;
      if (ttsAudio) {
        try {
          ttsAudio.onplaying = ttsAudio.onended = ttsAudio.onerror = null;
          ttsAudio.pause();
          ttsAudio.removeAttribute('src');
          if (typeof ttsAudio.load === 'function') ttsAudio.load();
        } catch (_) {}
        ttsAudio = null;
      }
      if (ttsUrl) { try { global.URL.revokeObjectURL(ttsUrl); } catch (_) {} ttsUrl = ''; }
      try { if (global.speechSynthesis) global.speechSynthesis.cancel(); } catch (_) {}
      state();
    }
    function cancelInput() {
      seq++; listening = false;
      var rec = recognition; recognition = null;
      if (rec) { rec.onstart = rec.onresult = rec.onerror = rec.onend = null; try { rec.abort(); } catch (_) {} }
      if (recorder) { recorder.ondataavailable = recorder.onstop = recorder.onerror = null; try { if (recorder.state !== 'inactive') recorder.stop(); } catch (_) {} recorder = null; }
      if (decodeAbort) decodeAbort.abort(); decodeAbort = null;
      releaseMedia(); state();
    }
    function interrupt() { cancelInput(); stopSpeech(); options.onInterrupt(); }
    function completeInput(token, text, final) {
      if (!current(token)) return;
      listening = false; state();
      if (!text.trim()) { options.notify('没有识别到语音，点击麦克风可重试'); return; }
      options.onTranscript(baseText ? baseText + ' ' + text : text);
      var confirm=typeof options.confirmBeforeSend==='function'&&options.confirmBeforeSend();
      if (enabled && final && !confirm) options.onSend();
      else if (final && confirm) state('文字已识别，请确认或编辑后点击发送','draft');
      else if (enabled) options.notify('语句未识别完整，文字已保留，可手动发送或重新说');
    }
    async function listen() {
      if (disposed || !options.current(owner)) return;
      interrupt();
      var token = seq, SR = global.SpeechRecognition || global.webkitSpeechRecognition;
      baseText = options.draft().replace(/\s+$/, ''); lastTranscript = finalTranscript = '';
      // 服务端识别可用时优先录音后交给服务端（大模型，比系统听写和本机小模型都准）；
      // 系统听写这次会话里失败过，也改走录音。
      var canRecord = !!(global.navigator.mediaDevices && global.navigator.mediaDevices.getUserMedia && global.MediaRecorder && global.XTJVoiceTranscription && global.XTJVoiceTranscription.transcribeBlob);
      var preferRecording = canRecord && !!global.XTJVoiceTranscription.serverAvailableNow && global.XTJVoiceTranscription.serverAvailableNow();
      if (SR && !(canRecord && (preferRecording || systemDictationFailed))) {
        try {
          var rec = new SR(); recognition = rec;
          rec.lang = 'zh-CN'; rec.interimResults = true; rec.continuous = false;
          rec.onresult = function(event) {
            if (!current(token) || recognition !== rec) return;
            var text = '', final = '';
            for (var i=0; i<event.results.length; i++) {
              if (!event.results[i] || !event.results[i][0]) continue;
              text += event.results[i][0].transcript;
              if (event.results[i].isFinal) final += event.results[i][0].transcript;
            }
            lastTranscript = text; finalTranscript = final;
            if (text) options.onTranscript(baseText ? baseText + ' ' + text : text);
          };
          rec.onend = function() {
            if (!current(token) || recognition !== rec) return;
            recognition = null; rec.onstart = rec.onresult = rec.onerror = rec.onend = null;
            completeInput(token, finalTranscript || lastTranscript, !!finalTranscript);
          };
          rec.onerror = function(event) {
            if (!current(token) || recognition !== rec) return;
            cancelInput();
            if (event.error === 'no-speech') {
              options.notify('没有识别到语音，点击麦克风可重试');
              return;
            }
            if (event.error !== 'not-allowed' && event.error !== 'aborted' && canRecord) {
              // 系统听写不可用（常见于 iPad / 添加到主屏幕）：之后改用录音识别。
              systemDictationFailed = true;
              options.notify('系统听写不可用，已改用录音识别，请再点一次麦克风');
              return;
            }
            options.notify(event.error === 'not-allowed' ? '请允许麦克风权限后重试' : '语音识别未完成，输入文字仍保留，可重试');
          };
          rec.onstart=function(){if(current(token)&&recognition===rec)state('正在聆听…','listening');};
          rec.start(); listening = true; state('正在等待麦克风权限…','permission');
        } catch (_) { cancelInput(); options.notify('系统语音识别无法启动，请重试或使用文字'); }
        return;
      }
      if (!global.navigator.mediaDevices || !global.navigator.mediaDevices.getUserMedia || !global.MediaRecorder || !global.XTJVoiceTranscription?.transcribeBlob) {
        options.notify('当前浏览器无法录音转写，请使用文字输入'); return;
      }
      if (!owner || !owner.user) {
        options.notify('录音转文字请先登录，或直接使用文字输入'); return;
      }
      listening = true; state('正在申请麦克风权限…','permission');
      try {
        var stream = await global.navigator.mediaDevices.getUserMedia({audio:true});
        if (!current(token)) { stream.getTracks().forEach(function(track) { track.stop(); }); return; }
        media = stream;
        var types = ['audio/webm;codecs=opus','audio/mp4','audio/webm'];
        var mime = types.find(function(type) { return global.MediaRecorder.isTypeSupported && global.MediaRecorder.isTypeSupported(type); });
        var capture = new global.MediaRecorder(stream,mime ? {mimeType:mime} : {}); recorder = capture;
        var chunks = [], size = 0;
        capture.ondataavailable = function(event) {
          if (!current(token) || !event.data || !event.data.size) return;
          size += event.data.size;
          if (size > 24*1024*1024) { cancelInput(); options.notify('录音过大，请缩短后重试'); return; }
          chunks.push(event.data);
        };
        capture.onerror = function() { if (current(token)) { cancelInput(); options.notify('录音失败，请检查麦克风后重试'); } };
        capture.onstop = async function() {
          if (!current(token)) return;
          releaseMedia();
          recorder = null; listening = false;
          var blob = new Blob(chunks,{type:capture.mimeType || mime || 'audio/webm'}); chunks = [];
          if (!blob.size) { state(); options.notify('未录到声音，请重试'); return; }
          decodeAbort = new AbortController(); state('正在识别语音…','initializing');
          try {
            var text = await global.XTJVoiceTranscription.transcribeBlob(blob,{owner:owner.user,signal:decodeAbort.signal,onState:function(job) { if (current(token)) state(job.label,job.phase||'recognition',job.progress); }});
            if (!current(token)) return;
            decodeAbort = null; completeInput(token,text,true);
          } catch (_) { if (current(token)) { decodeAbort = null; state(); options.notify('语音识别失败，可重新录音；文字草稿仍保留'); } }
        };
        capture.start(250); state('正在录音，点击麦克风结束（最长 90 秒）','recording');
        recordTimer = setTimeout(function() { if (current(token) && capture.state === 'recording') capture.stop(); },90000);
      } catch (_) { if (current(token)) { cancelInput(); options.notify('无法使用麦克风，请检查权限后重试'); } }
    }
    function toggleListening() {
      if (disposed || !options.current(owner)) return;
      if (listening) {
        if (recognition) { try { recognition.stop(); } catch (_) { cancelInput(); } }
        else if (recorder) { try { if (recorder.state === 'recording') recorder.stop(); } catch (_) { cancelInput(); } }
        else cancelInput(); // A second click cancels pending permission, not a new request.
        return;
      }
      if (decodeAbort) { cancelInput(); return; }
      void listen();
    }
    function speak(value, autoContinue) {
      cancelInput(); stopSpeech();
      if (!options.current(owner)) return;
      var text = speechText(value);
      if (!text) return;
      if (text.length > 50000) { text = text.slice(0,50000); options.notify('回复较长，本次朗读前 5 万字'); }
      var speechToken = speechSeq;
      function speechCurrent(){return !disposed&&speechToken===speechSeq&&options.current(owner);}
      // ★ 2026-11-14：先试服务端朗读（DeepSeek TTS，音色自然、移动端一致）；
      //   未配置/失败时无缝回落到浏览器语音合成，不提示错误、不打断对话。
      if (serverSpeak(text, speechToken, speechCurrent, autoContinue)) return;
      browseSpeak(text, speechToken, speechCurrent, autoContinue);
    }
    function browseSpeak(text, speechToken, speechCurrent, autoContinue) {
      if (!global.speechSynthesis || !global.SpeechSynthesisUtterance) { options.notify('当前浏览器不支持朗读，仍可使用语音输入'); return; }
      var parts = text.match(/[\s\S]{1,220}(?:[。！？\n]|$)|[\s\S]{1,220}/g) || [text];
      var index = 0;
      function next() {
        if (!speechCurrent()) return;
        if (index >= parts.length) { speaking = false; utterance = null; state(); if (enabled && autoContinue) void listen(); return; }
        var speech = new global.SpeechSynthesisUtterance(parts[index++]); utterance = speech;
        speech.lang = 'zh-CN'; speech.rate = 1;
        var voices = global.speechSynthesis.getVoices();
        var voice = voices.find(function(item) { return /^zh/i.test(item.lang) && item.localService; }) || voices.find(function(item) { return /^zh/i.test(item.lang); });
        if (voice) speech.voice = voice;
        speech.onend = next;
        speech.onerror = function() { if (speechCurrent()) { stopSpeech(); options.notify('浏览器暂停了朗读，点击回复下的“朗读”可重试'); } };
        speech.onstart=function(){if(speechCurrent()){speaking=true;state('正在朗读，点击麦克风可打断并提问','speaking');}};
        speaking = false; state('正在准备朗读，点击麦克风可打断','speech_wait');
        try { global.speechSynthesis.speak(speech); }
        catch (_) { stopSpeech(); options.notify('朗读暂时无法启动，点击回复下的“朗读”可重试'); }
      }
      next();
    }
    // 服务端朗读：按 600 字切段串行播放。首段就失败 → 回落到浏览器合成；
    // 中途失败 → 停止并提示重试（避免半截朗读突然换音色）。
    function serverSpeak(text, speechToken, speechCurrent, autoContinue) {
      if (ttsUnavailable || (ttsUnavailableUntil && Date.now() < ttsUnavailableUntil)) return false;
      if (!global.fetch || !global.Audio || !global.URL) return false;
      var parts = text.match(/[\s\S]{1,600}(?:[。！？\n]|$)|[\s\S]{1,600}/g) || [text];
      var index = 0, started = false;
      // 整段朗读锁定一次音色，避免切换音色设置时后半段突兀变声。
      var _voice = 'stella';
      try { if (typeof options.getVoice === 'function') { var v = options.getVoice(); if (v === 'stella' || v === 'tide') _voice = v; } } catch (_) {}
      function finish() { if (!speechCurrent()) return; speaking = false; state(); if (enabled && autoContinue) void listen(); }
      function playNext() {
        if (!speechCurrent()) return;
        if (index >= parts.length) { finish(); return; }
        var chunk = parts[index++];
        var ctrl = new global.AbortController();
        ttsAbort = ctrl;
        var reqTimer = setTimeout(function() { try { ctrl.abort('timeout'); } catch (_) {} }, 60000);
        function clearReqTimer() { if (reqTimer) { clearTimeout(reqTimer); reqTimer = null; } }
        speaking = false; state('正在准备朗读，点击麦克风可打断','speech_wait');
        // 登录用户带令牌（过期会话会被续期）；访客直接用普通 fetch，走 15 天公开窗口。
        var reqInit = {
          method: 'POST', timeoutMs: 60000, background: true, signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: chunk, voice: _voice })
        };
        var ttsRequest = (global.currentUser && typeof global.xtjProtectedFetch === 'function')
          ? global.xtjProtectedFetch('/api/agent/tts', reqInit)
          : global.fetch('/api/agent/tts', reqInit);
        ttsRequest.then(function(response) {
          if (!response.ok) {
            return response.json().catch(function() { return null; }).then(function(payload) {
              var err = new Error('tts unavailable');
              err.httpStatus = response.status;
              err.code = payload && payload.code ? String(payload.code) : '';
              throw err;
            });
          }
          return response.blob();
        }).then(function(blob) {
          clearReqTimer();
          if (!speechCurrent()) return;
          ttsAbort = null;
          var url = global.URL.createObjectURL(blob);
          ttsUrl = url;
          var audio = new global.Audio(url);
          ttsAudio = audio;
          var settled = false;
          function cleanupAudio() {
            try {
              audio.onplaying = audio.onended = audio.onerror = null;
              audio.pause();
              audio.removeAttribute('src');
              if (typeof audio.load === 'function') audio.load();
            } catch (_) {}
            try { global.URL.revokeObjectURL(url); } catch (_) {}
            if (ttsUrl === url) ttsUrl = '';
            if (ttsAudio === audio) ttsAudio = null;
          }
          function handlePlayError(fromPlayCatch) {
            if (settled) return;
            settled = true;
            cleanupAudio();
            if (!speechCurrent()) return;
            if (!started) {
              if (fromPlayCatch) ttsUnavailableUntil = Date.now() + 60000;
              browseSpeak(text, speechToken, speechCurrent, autoContinue);
            } else {
              speaking = false;
              state();
              options.notify(fromPlayCatch ? '朗读被浏览器暂停，点击回复下的“朗读”可重试' : '朗读播放失败，点击回复下的“朗读”可重试');
            }
          }
          audio.onplaying = function() { if (!speechCurrent()) return; started = true; speaking = true; state('正在朗读，点击麦克风可打断并提问','speaking'); };
          audio.onended = function() {
            if (settled) return;
            settled = true;
            cleanupAudio();
            playNext();
          };
          audio.onerror = function() { handlePlayError(false); };
          var played = audio.play();
          if (played && typeof played.catch === 'function') played.catch(function() { handlePlayError(true); });
        }).catch(function(err) {
          clearReqTimer();
          if (!speechCurrent()) return;
          ttsAbort = null;
          if (started) { speaking = false; state(); options.notify('朗读中断，点击回复下的“朗读”可重试'); return; }
          var status = err && Number(err.httpStatus) || 0;
          var errCode = err && err.code ? String(err.code) : '';
          if (status === 404 || status === 501 || (status === 503 && errCode === 'tts_unconfigured')) {
            ttsUnavailable = true;
            browseSpeak(text, speechToken, speechCurrent, autoContinue);
            return;
          }
          ttsUnavailableUntil = Date.now() + 60000;
          browseSpeak(text, speechToken, speechCurrent, autoContinue);
        });
      }
      playNext();
      return true;
    }
    function setEnabled(value) {
      enabled = !!value; writeVoiceEnabled(enabled); cancelInput(); stopSpeech(); state();
      if (enabled) { options.notify('语音对话已开启：完整识别后发送，回复朗读完会继续聆听'); void listen(); }
    }
    function suspend() { enabled = false; cancelInput(); stopSpeech(); }
    var suspendedByVisibility = false;
    function visibility() {
      if (global.document.hidden) {
        if (enabled) { suspendedByVisibility = true; cancelInput(); stopSpeech(); }
        else if (listening || decodeAbort || speaking || utterance || ttsAbort || ttsAudio) { cancelInput(); stopSpeech(); }
        return;
      }
      if (suspendedByVisibility) {
        suspendedByVisibility = false;
        if (enabled) { options.notify('已恢复语音对话'); void listen(); }
      }
    }
    function identityChanged() { if (!options.current(owner)) suspend(); }
    global.document.addEventListener('visibilitychange',visibility);
    global.addEventListener('pagehide',suspend);
    global.addEventListener('xtj:auth-changed',identityChanged);
    return {listen:toggleListening,cancelInput:cancelInput,speak:speak,stopSpeech:stopSpeech,setEnabled:setEnabled,syncState:function() { state(); },
      reply:function(text) { if (enabled) speak(text,true); },
      isEnabled:function() { return enabled; }, isSpeaking:function() { return speaking || !!utterance || !!ttsAbort || !!ttsAudio; },
      dispose:function() { suspend(); disposed = true; global.document.removeEventListener('visibilitychange',visibility); global.removeEventListener('pagehide',suspend); global.removeEventListener('xtj:auth-changed',identityChanged); }};
  }
  core.VoiceConversation = {create:create,speechText:speechText};
}(window));
