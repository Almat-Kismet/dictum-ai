{\rtf1\ansi\ansicpg1251\cocoartf2822
\cocoatextscaling0\cocoaplatform0{\fonttbl\f0\fswiss\fcharset0 Helvetica;}
{\colortbl;\red255\green255\blue255;}
{\*\expandedcolortbl;;}
\paperw11900\paperh16840\margl1440\margr1440\vieww11520\viewh8400\viewkind0
\pard\tx720\tx1440\tx2160\tx2880\tx3600\tx4320\tx5040\tx5760\tx6480\tx7200\tx7920\tx8640\pardirnatural\partightenfactor0

\f0\fs24 \cf0 <script>\
if (typeof window.dictumVarsInited === 'undefined') \{\
    window.dictumVarsInited = true;\
    window.d_mediaRecorder = null;\
    window.d_audioChunks = [];\
    window.d_audioStream = null;\
    window.d_stopwatchInterval = null;\
    window.d_startTime = 0;\
    window.d_accumulatedTime = 0;\
    window.d_isRunning = false;\
    window.d_wakeLock = null; // \uc0\u1044 \u1083 \u1103  \u1091 \u1087 \u1088 \u1072 \u1074 \u1083 \u1077 \u1085 \u1080 \u1103  \u1101 \u1082 \u1088 \u1072 \u1085 \u1086 \u1084 \
    window.d_warning55Shown = false; // \uc0\u1060 \u1083 \u1072 \u1075  \u1076 \u1083 \u1103  \u1074 \u1072 \u1088 \u1085 \u1080 \u1085 \u1075 \u1072  \u1086  55 \u1084 \u1080 \u1085 \u1091 \u1090 \u1072 \u1093 \
\}\
\
// \uc0\u1053 \u1054 \u1042 \u1054 \u1045 : \u1059 \u1087 \u1088 \u1072 \u1074 \u1083 \u1077 \u1085 \u1080 \u1077  \u1085 \u1077 \u1074 \u1099 \u1082 \u1083 \u1102 \u1095 \u1077 \u1085 \u1080 \u1077 \u1084  \u1101 \u1082 \u1088 \u1072 \u1085 \u1072  (Wake Lock API)\
window.requestWakeLock = async function() \{\
    try \{\
        if ('wakeLock' in navigator) \{\
            window.d_wakeLock = await navigator.wakeLock.request('screen');\
            console.log('[WakeLock] Screen is locked to stay awake');\
        \}\
    \} catch (err) \{\
        console.warn(`[WakeLock] Failed: $\{err.message\}`);\
    \}\
\};\
\
window.releaseWakeLock = function() \{\
    if (window.d_wakeLock !== null) \{\
        window.d_wakeLock.release();\
        window.d_wakeLock = null;\
        console.log('[WakeLock] Released');\
    \}\
\};\
\
// \uc0\u1045 \u1089 \u1083 \u1080  \u1102 \u1079 \u1077 \u1088  \u1089 \u1074 \u1077 \u1088 \u1085 \u1091 \u1083  \u1073 \u1088 \u1072 \u1091 \u1079 \u1077 \u1088  \u1080  \u1088 \u1072 \u1079 \u1074 \u1077 \u1088 \u1085 \u1091 \u1083  - \u1085 \u1091 \u1078 \u1085 \u1086  \u1087 \u1077 \u1088 \u1077 \u1079 \u1072 \u1093 \u1074 \u1072 \u1090 \u1080 \u1090 \u1100  WakeLock\
document.addEventListener('visibilitychange', async () => \{\
    if (window.d_wakeLock !== null && document.visibilityState === 'visible' && window.d_isRunning) \{\
        await window.requestWakeLock();\
    \}\
\});\
\
// \uc0\u1053 \u1054 \u1042 \u1054 \u1045 : \u1042 \u1086 \u1089 \u1089 \u1090 \u1072 \u1085 \u1086 \u1074 \u1083 \u1077 \u1085 \u1080 \u1077  \u1087 \u1086 \u1089 \u1083 \u1077 \u1076 \u1085 \u1077 \u1075 \u1086  \u1088 \u1077 \u1079 \u1091 \u1083 \u1100 \u1090 \u1072 \u1090 \u1072  (\u1076 \u1086  12 \u1095 \u1072 \u1089 \u1086 \u1074 )\
window.fetchLatestResult = async function() \{\
    const token = localStorage.getItem('access_token');\
    if (!token) return; // \uc0\u1045 \u1089 \u1083 \u1080  \u1085 \u1077  \u1079 \u1072 \u1083 \u1086 \u1075 \u1080 \u1085 \u1077 \u1085  - \u1085 \u1080 \u1095 \u1077 \u1075 \u1086  \u1085 \u1077  \u1076 \u1077 \u1083 \u1072 \u1077 \u1084 \
\
    try \{\
        const response = await fetch('https://api.dictum.kz/jobs/latest', \{\
            headers: \{ 'Authorization': `Bearer $\{token\}` \}\
        \});\
        \
        if (response.ok) \{\
            const data = await response.json();\
            \
            if (data.status === 'done' && data.result_text) \{\
                // \uc0\u1055 \u1091 \u1096 \u1080 \u1084  \u1089 \u1086 \u1093 \u1088 \u1072 \u1085 \u1077 \u1085 \u1085 \u1099 \u1081  \u1090 \u1077 \u1082 \u1089 \u1090  \u1074  \u1041 \u1072 \u1073 \u1073 \u1083 , \u1095 \u1090 \u1086 \u1073 \u1099  \u1086 \u1085  \u1087 \u1086 \u1083 \u1086 \u1078 \u1080 \u1083  \u1077 \u1075 \u1086  \u1074  Custom State\
                if (typeof bubble_fn_save_text === 'function') \{\
                    bubble_fn_save_text(data.result_text);\
                    console.log("[Restore] Successfully restored latest text to Bubble state.");\
                \}\
            \} else if (data.status && data.status.startsWith('processing')) \{\
                // \uc0\u1045 \u1089 \u1083 \u1080  \u1102 \u1079 \u1077 \u1088  \u1086 \u1073 \u1085 \u1086 \u1074 \u1080 \u1083  \u1089 \u1090 \u1088 \u1072 \u1085 \u1080 \u1094 \u1091  \u1087 \u1088 \u1103 \u1084 \u1086  \u1074 \u1086  \u1074 \u1088 \u1077 \u1084 \u1103  \u1079 \u1072 \u1075 \u1088 \u1091 \u1079 \u1082 \u1080 /\u1086 \u1073 \u1088 \u1072 \u1073 \u1086 \u1090 \u1082 \u1080  - \u1087 \u1088 \u1086 \u1076 \u1086 \u1083 \u1078 \u1072 \u1077 \u1084  \u1089 \u1083 \u1077 \u1076 \u1080 \u1090 \u1100 !\
                window.pollForResults(data.job_id);\
            \}\
        \}\
    \} catch (e) \{\
        console.error("[Restore] Error fetching latest job:", e);\
    \}\
\};\
\
// \uc0\u1040 \u1075 \u1088 \u1077 \u1089 \u1089 \u1080 \u1074 \u1085 \u1086  \u1078 \u1076 \u1077 \u1084  \u1079 \u1072 \u1075 \u1088 \u1091 \u1079 \u1082 \u1080  \u1041 \u1072 \u1073 \u1073 \u1083 \u1072  \u1080  \u1089 \u1088 \u1072 \u1079 \u1091  \u1087 \u1099 \u1090 \u1072 \u1077 \u1084 \u1089 \u1103  \u1074 \u1086 \u1089 \u1089 \u1090 \u1072 \u1085 \u1086 \u1074 \u1080 \u1090 \u1100  \u1090 \u1077 \u1082 \u1089 \u1090 \
window.initRestore = () => \{\
    let attempts = 0;\
    const interval = setInterval(() => \{\
        attempts++;\
        if (typeof bubble_fn_save_text === 'function') \{\
            clearInterval(interval);\
            window.fetchLatestResult();\
        \} else if (attempts > 100) \{\
            clearInterval(interval);\
        \}\
    \}, 50);\
\};\
// \uc0\u1047 \u1072 \u1087 \u1091 \u1089 \u1082 \u1072 \u1077 \u1084  \u1087 \u1088 \u1080  \u1079 \u1072 \u1075 \u1088 \u1091 \u1079 \u1082 \u1077  \u1089 \u1082 \u1088 \u1080 \u1087 \u1090 \u1072 \
window.initRestore();\
\
\
window.updateDisplay = function() \{\
    let totalMs = window.d_accumulatedTime;\
    if (window.d_isRunning) totalMs += (Date.now() - window.d_startTime);\
    const totalSeconds = Math.floor(totalMs / 1000);\
    const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0');\
    const seconds = (totalSeconds % 60).toString().padStart(2, '0');\
    \
    const timerDisplay = document.getElementById('timer_display');\
    if (timerDisplay) \{\
        timerDisplay.innerText = `$\{minutes\}:$\{seconds\}`;\
    \}\
\
    // \uc0\u1053 \u1054 \u1042 \u1054 \u1045 : \u1055 \u1088 \u1077 \u1076 \u1091 \u1087 \u1088 \u1077 \u1078 \u1076 \u1077 \u1085 \u1080 \u1077  \u1085 \u1072  55 \u1084 \u1080 \u1085 \u1091 \u1090 \u1077  (3300 \u1089 \u1077 \u1082 \u1091 \u1085 \u1076 )\
    if (totalSeconds >= 3300 && !window.d_warning55Shown) \{\
        window.d_warning55Shown = true;\
        // setTimeout \uc0\u1095 \u1090 \u1086 \u1073 \u1099  \u1085 \u1077  \u1073 \u1083 \u1086 \u1082 \u1080 \u1088 \u1086 \u1074 \u1072 \u1090 \u1100  \u1086 \u1090 \u1088 \u1080 \u1089 \u1086 \u1074 \u1082 \u1091  \u1094 \u1080 \u1092 \u1088 \
        setTimeout(() => alert("\uc0\u1042 \u1085 \u1080 \u1084 \u1072 \u1085 \u1080 \u1077 ! \u1047 \u1072 \u1087 \u1080 \u1089 \u1100  \u1076 \u1083 \u1080 \u1090 \u1089 \u1103  \u1091 \u1078 \u1077  55 \u1084 \u1080 \u1085 \u1091 \u1090 . \u1056 \u1077 \u1082 \u1086 \u1084 \u1077 \u1085 \u1076 \u1091 \u1077 \u1090 \u1089 \u1103  \u1079 \u1072 \u1074 \u1077 \u1088 \u1096 \u1080 \u1090 \u1100  \u1077 \u1105  \u1074  \u1073 \u1083 \u1080 \u1078 \u1072 \u1081 \u1096 \u1077 \u1077  \u1074 \u1088 \u1077 \u1084 \u1103 , \u1080 \u1085 \u1072 \u1095 \u1077  \u1092 \u1072 \u1081 \u1083  \u1087 \u1088 \u1077 \u1074 \u1099 \u1089 \u1080 \u1090  \u1076 \u1086 \u1087 \u1091 \u1089 \u1090 \u1080 \u1084 \u1099 \u1081  \u1089 \u1080 \u1089 \u1090 \u1077 \u1084 \u1086 \u1081  \u1088 \u1072 \u1079 \u1084 \u1077 \u1088 ."), 10);\
    \}\
\};\
\
window.startTimer = function() \{\
    if (window.d_isRunning) return;\
    window.d_startTime = Date.now();\
    window.d_isRunning = true;\
    window.d_stopwatchInterval = setInterval(window.updateDisplay, 200);\
\};\
\
window.pauseTimer = function() \{\
    if (!window.d_isRunning) return;\
    window.d_accumulatedTime += Date.now() - window.d_startTime;\
    window.d_isRunning = false;\
    clearInterval(window.d_stopwatchInterval);\
\};\
\
window.stopAndResetTimer = function() \{\
    if (window.d_isRunning) window.d_accumulatedTime += Date.now() - window.d_startTime;\
    window.d_isRunning = false;\
    clearInterval(window.d_stopwatchInterval);\
    const finalDuration = window.d_accumulatedTime;\
    window.d_startTime = 0;\
    window.d_accumulatedTime = 0;\
    window.d_warning55Shown = false; // \uc0\u1057 \u1073 \u1088 \u1072 \u1089 \u1099 \u1074 \u1072 \u1077 \u1084  \u1092 \u1083 \u1072 \u1075  \u1087 \u1088 \u1077 \u1076 \u1091 \u1087 \u1088 \u1077 \u1078 \u1076 \u1077 \u1085 \u1080 \u1103 \
    window.updateDisplay(); // \uc0\u1054 \u1073 \u1085 \u1091 \u1083 \u1103 \u1077 \u1084  \u1074 \u1080 \u1079 \u1091 \u1072 \u1083 \u1100 \u1085 \u1086 \
    return finalDuration;\
\};\
\
window.getDurationSec = function() \{\
    let total = window.d_accumulatedTime;\
    if (window.d_isRunning) total += (Date.now() - window.d_startTime);\
    return total / 1000;\
\};\
\
window.sendProgressToBubble = function(percent) \{\
    if (typeof bubble_fn_progress === 'function') \{\
        bubble_fn_progress(percent);\
    \}\
\};\
\
window.checkMicrophonePermission = async function() \{\
    try \{\
        const stream = await navigator.mediaDevices.getUserMedia(\{ audio: true \});\
        stream.getTracks().forEach(track => track.stop());\
        return true;\
    \} catch (err) \{\
        console.warn("Microphone access denied or error:", err);\
        return false;\
    \}\
\};\
\
window.startRecording = async () => \{\
    const hasPermission = await window.checkMicrophonePermission();\
    if (!hasPermission) \{\
        alert("\uc0\u1055 \u1086 \u1078 \u1072 \u1083 \u1091 \u1081 \u1089 \u1090 \u1072 , \u1088 \u1072 \u1079 \u1088 \u1077 \u1096 \u1080 \u1090 \u1077  \u1076 \u1086 \u1089 \u1090 \u1091 \u1087  \u1082  \u1084 \u1080 \u1082 \u1088 \u1086 \u1092 \u1086 \u1085 \u1091  \u1074  \u1085 \u1072 \u1089 \u1090 \u1088 \u1086 \u1081 \u1082 \u1072 \u1093  \u1074 \u1072 \u1096 \u1077 \u1075 \u1086  \u1073 \u1088 \u1072 \u1091 \u1079 \u1077 \u1088 \u1072 .");\
        return;\
    \}\
\
    try \{\
        window.d_audioStream = await navigator.mediaDevices.getUserMedia(\{ audio: true \});\
        window.d_mediaRecorder = new MediaRecorder(window.d_audioStream);\
        window.d_audioChunks = [];\
        \
        window.startTimer();\
        window.requestWakeLock(); // \uc0\u1042 \u1082 \u1083 \u1102 \u1095 \u1072 \u1077 \u1084  \u1091 \u1076 \u1077 \u1088 \u1078 \u1072 \u1085 \u1080 \u1077  \u1101 \u1082 \u1088 \u1072 \u1085 \u1072 \
        \
        window.d_mediaRecorder.ondataavailable = (e) => \{ if (e.data.size > 0) window.d_audioChunks.push(e.data); \};\
        window.d_mediaRecorder.start();\
        window.sendProgressToBubble(0); \
    \} catch (err) \{\
        console.error(err);\
        alert("\uc0\u1053 \u1077  \u1091 \u1076 \u1072 \u1083 \u1086 \u1089 \u1100  \u1079 \u1072 \u1087 \u1091 \u1089 \u1090 \u1080 \u1090 \u1100  \u1084 \u1080 \u1082 \u1088 \u1086 \u1092 \u1086 \u1085 . \u1055 \u1088 \u1086 \u1074 \u1077 \u1088 \u1100 \u1090 \u1077  \u1085 \u1072 \u1089 \u1090 \u1088 \u1086 \u1081 \u1082 \u1080  \u1091 \u1089 \u1090 \u1088 \u1086 \u1081 \u1089 \u1090 \u1074 \u1072 .");\
    \}\
\};\
\
window.pauseRecording = () => \{ \
    if (window.d_mediaRecorder && window.d_mediaRecorder.state === "recording") \{ \
        window.d_mediaRecorder.pause(); \
        window.pauseTimer(); \
        window.releaseWakeLock(); // \uc0\u1057 \u1085 \u1080 \u1084 \u1072 \u1077 \u1084  \u1091 \u1076 \u1077 \u1088 \u1078 \u1072 \u1085 \u1080 \u1077  \u1101 \u1082 \u1088 \u1072 \u1085 \u1072  \u1085 \u1072  \u1087 \u1072 \u1091 \u1079 \u1077 \
    \} \
\};\
\
window.resumeRecording = () => \{ \
    if (window.d_mediaRecorder && window.d_mediaRecorder.state === "paused") \{ \
        window.d_mediaRecorder.resume(); \
        window.startTimer(); \
        window.requestWakeLock(); // \uc0\u1057 \u1085 \u1086 \u1074 \u1072  \u1074 \u1082 \u1083 \u1102 \u1095 \u1072 \u1077 \u1084  \u1091 \u1076 \u1077 \u1088 \u1078 \u1072 \u1085 \u1080 \u1077 \
    \} \
\};\
\
window.cancelRecording = () => \{ \
    if (window.d_mediaRecorder) \{ \
        window.d_mediaRecorder.stop(); \
        window.stopAndResetTimer(); \
        window.sendProgressToBubble(0); \
        window.releaseWakeLock(); // \uc0\u1057 \u1085 \u1080 \u1084 \u1072 \u1077 \u1084  \u1091 \u1076 \u1077 \u1088 \u1078 \u1072 \u1085 \u1080 \u1077 \
    \} \
\};\
\
window.pollForResults = async function(jobId) \{\
    const statusUrl = `https://api.dictum.kz/status/$\{jobId\}`;\
    let attempts = 0;\
    window.sendProgressToBubble(10); \
\
    const interval = setInterval(async () => \{\
        attempts++;\
        try \{\
            const token = localStorage.getItem('access_token');\
            if (!token) \{\
                clearInterval(interval);\
                alert("\uc0\u1054 \u1096 \u1080 \u1073 \u1082 \u1072  \u1072 \u1074 \u1090 \u1086 \u1088 \u1080 \u1079 \u1072 \u1094 \u1080 \u1080 . \u1057 \u1076 \u1077 \u1083 \u1072 \u1081 \u1090 \u1077  \u1083 \u1086 \u1075 \u1072 \u1091 \u1090  \u1080  \u1079 \u1072 \u1081 \u1076 \u1080 \u1090 \u1077  \u1079 \u1072 \u1085 \u1086 \u1074 \u1086 .");\
                return;\
            \}\
\
            const response = await fetch(statusUrl, \{ \
                headers: \{ 'Authorization': `Bearer $\{token\}` \} \
            \});\
            \
            if (!response.ok) \{\
                const errorData = await response.json().catch(() => (\{\}));\
                const errMsg = errorData.detail || "\uc0\u1053 \u1077 \u1080 \u1079 \u1074 \u1077 \u1089 \u1090 \u1085 \u1072 \u1103  \u1086 \u1096 \u1080 \u1073 \u1082 \u1072  \u1089 \u1077 \u1088 \u1074 \u1077 \u1088 \u1072 ";\
                \
                if (response.status === 401) \{\
                    clearInterval(interval);\
                    alert("\uc0\u1057 \u1077 \u1089 \u1089 \u1080 \u1103  \u1080 \u1089 \u1090 \u1077 \u1082 \u1083 \u1072  (401). \u1055 \u1086 \u1078 \u1072 \u1083 \u1091 \u1081 \u1089 \u1090 \u1072 , \u1074 \u1099 \u1081 \u1076 \u1080 \u1090 \u1077  \u1080  \u1079 \u1072 \u1081 \u1076 \u1080 \u1090 \u1077  \u1079 \u1072 \u1085 \u1086 \u1074 \u1086 .");\
                    window.sendProgressToBubble(0);\
                    return;\
                \}\
                \
                if (response.status === 403 || response.status === 410) \{\
                    clearInterval(interval);\
                    alert("\uc0\u1054 \u1096 \u1080 \u1073 \u1082 \u1072 : " + errMsg);\
                    window.sendProgressToBubble(0);\
                    return;\
                \}\
            \}\
\
            const data = await response.json();\
\
            switch (data.status) \{\
                case "processing_upload": window.sendProgressToBubble(20); break;\
                case "processing_validation": window.sendProgressToBubble(30); break;\
                case "processing_compression": window.sendProgressToBubble(45); break;\
                case "processing_transcription": window.sendProgressToBubble(65); break;\
                case "processing_llm": window.sendProgressToBubble(85); break;\
                case "done":\
                    clearInterval(interval);\
                    window.sendProgressToBubble(100);\
                    if (typeof bubble_fn_save_text === 'function') \{\
                        bubble_fn_save_text(data.result_text);\
                    \}\
                    break;\
                case "error":\
                    clearInterval(interval);\
                    window.sendProgressToBubble(0);\
                    alert("\uc0\u1055 \u1088 \u1086 \u1080 \u1079 \u1086 \u1096 \u1083 \u1072  \u1086 \u1096 \u1080 \u1073 \u1082 \u1072  \u1087 \u1088 \u1080  \u1086 \u1073 \u1088 \u1072 \u1073 \u1086 \u1090 \u1082 \u1077 : " + (data.result_text || "\u1055 \u1086 \u1087 \u1088 \u1086 \u1073 \u1091 \u1081 \u1090 \u1077  \u1077 \u1097 \u1077  \u1088 \u1072 \u1079 ."));\
                    break;\
            \}\
            \
            if (attempts > 360) \{\
                clearInterval(interval);\
                window.sendProgressToBubble(0);\
            \} \
\
        \} catch (e) \{ console.error("Polling error:", e); \}\
    \}, 2000);\
\};\
\
window.stopRecording = async () => \{\
    if (!window.d_mediaRecorder) return;\
    const durationSec = window.getDurationSec();\
    window.pauseTimer(); \
    window.releaseWakeLock(); // \uc0\u1057 \u1085 \u1080 \u1084 \u1072 \u1077 \u1084  \u1091 \u1076 \u1077 \u1088 \u1078 \u1072 \u1085 \u1080 \u1077  \u1101 \u1082 \u1088 \u1072 \u1085 \u1072 \
\
    window.d_mediaRecorder.onstop = async () => \{\
        if(window.d_audioStream) window.d_audioStream.getTracks().forEach(t => t.stop());\
        const audioBlob = new Blob(window.d_audioChunks, \{ type: 'audio/wav' \});\
\
        if (audioBlob.size / 1024 / 1024 > 40) \{ alert("\uc0\u1060 \u1072 \u1081 \u1083  \u1089 \u1083 \u1080 \u1096 \u1082 \u1086 \u1084  \u1073 \u1086 \u1083 \u1100 \u1096 \u1086 \u1081  (>40MB)"); window.stopAndResetTimer(); return; \}\
        if (durationSec > 3600) \{ alert("\uc0\u1047 \u1072 \u1087 \u1080 \u1089 \u1100  \u1089 \u1083 \u1080 \u1096 \u1082 \u1086 \u1084  \u1076 \u1083 \u1080 \u1085 \u1085 \u1072 \u1103  (>1\u1095 )"); window.stopAndResetTimer(); return; \}\
\
        window.sendProgressToBubble(5);\
\
        let userPrompt = "";\
        const inputElem = document.getElementById('user_prompt_input');\
        if (inputElem && inputElem.value) \{\
            userPrompt = inputElem.value;\
        \}\
\
        try \{\
            const token = localStorage.getItem('access_token');\
            if (!token) \{\
                alert("\uc0\u1053 \u1077 \u1090  \u1090 \u1086 \u1082 \u1077 \u1085 \u1072  \u1076 \u1086 \u1089 \u1090 \u1091 \u1087 \u1072 . \u1057 \u1076 \u1077 \u1083 \u1072 \u1081 \u1090 \u1077  \u1083 \u1086 \u1075 \u1072 \u1091 \u1090  \u1080  \u1074 \u1086 \u1081 \u1076 \u1080 \u1090 \u1077  \u1079 \u1072 \u1085 \u1086 \u1074 \u1086 !");\
                window.stopAndResetTimer(); window.sendProgressToBubble(0); return;\
            \}\
\
            const tokenResponse = await fetch('https://api.dictum.kz/auth/token', \{ \
                headers: \{ 'Authorization': `Bearer $\{token\}` \}\
            \});\
\
            if (!tokenResponse.ok) \{\
                alert("\uc0\u1054 \u1096 \u1080 \u1073 \u1082 \u1072  \u1072 \u1074 \u1090 \u1086 \u1088 \u1080 \u1079 \u1072 \u1094 \u1080 \u1080  \u1087 \u1088 \u1080  \u1079 \u1072 \u1087 \u1088 \u1086 \u1089 \u1077  \u1090 \u1086 \u1082 \u1077 \u1085 \u1072  \u1079 \u1072 \u1075 \u1088 \u1091 \u1079 \u1082 \u1080 . \u1055 \u1077 \u1088 \u1077 \u1079 \u1072 \u1081 \u1076 \u1080 \u1090 \u1077  \u1074  \u1072 \u1082 \u1082 \u1072 \u1091 \u1085 \u1090 .");\
                window.stopAndResetTimer(); window.sendProgressToBubble(0); return;\
            \}\
            const tokenData = await tokenResponse.json();\
            \
            const formData = new FormData();\
            formData.append('file', audioBlob, 'record.wav');\
            formData.append('user_instruction', userPrompt); \
\
            const response = await fetch('https://api.dictum.kz/upload', \{\
                method: 'POST',\
                headers: \{\
                    'x-upload-token': tokenData.token,\
                    'Authorization': `Bearer $\{token\}` \
                \},\
                body: formData\
            \});\
\
            if (!response.ok) \{\
                 const errData = await response.json().catch(() => null);\
                 let msg = "\uc0\u1054 \u1096 \u1080 \u1073 \u1082 \u1072  \u1086 \u1090 \u1087 \u1088 \u1072 \u1074 \u1082 \u1080  \u1092 \u1072 \u1081 \u1083 \u1072  \u1085 \u1072  \u1089 \u1077 \u1088 \u1074 \u1077 \u1088 .";\
                 if (response.status === 422) \{\
                     msg = "\uc0\u1054 \u1096 \u1080 \u1073 \u1082 \u1072  \u1074 \u1072 \u1083 \u1080 \u1076 \u1072 \u1094 \u1080 \u1080  \u1076 \u1072 \u1085 \u1085 \u1099 \u1093 . \u1055 \u1088 \u1086 \u1074 \u1077 \u1088 \u1100 \u1090 \u1077  \u1087 \u1088 \u1072 \u1074 \u1080 \u1083 \u1100 \u1085 \u1086 \u1089 \u1090 \u1100  \u1079 \u1072 \u1087 \u1086 \u1083 \u1085 \u1077 \u1085 \u1080 \u1103  \u1092 \u1086 \u1088 \u1084 \u1099 .";\
                 \} else if (errData && errData.detail) \{\
                     msg = errData.detail;\
                 \}\
                 alert(msg);\
                 window.stopAndResetTimer(); window.sendProgressToBubble(0); return;\
            \}\
            \
            const result = await response.json();\
            window.stopAndResetTimer();\
            \
            if (result.status === "queued") \{\
                window.pollForResults(result.job_id);\
            \}\
\
        \} catch (err) \{\
            console.error("Network Error:", err);\
            alert("\uc0\u1054 \u1096 \u1080 \u1073 \u1082 \u1072  \u1089 \u1077 \u1090 \u1080 . \u1055 \u1088 \u1086 \u1074 \u1077 \u1088 \u1100 \u1090 \u1077  \u1087 \u1086 \u1076 \u1082 \u1083 \u1102 \u1095 \u1077 \u1085 \u1080 \u1077  \u1082  \u1080 \u1085 \u1090 \u1077 \u1088 \u1085 \u1077 \u1090 \u1091 .");\
            window.stopAndResetTimer();\
            window.sendProgressToBubble(0);\
        \}\
    \};\
    window.d_mediaRecorder.stop();\
\};\
</script>}