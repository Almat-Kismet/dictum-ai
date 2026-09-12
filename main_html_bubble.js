<script>
if (typeof window.dictumVarsInited === 'undefined') {
    window.dictumVarsInited = true;
    window.d_mediaRecorder = null;
    window.d_audioChunks = [];
    window.d_audioStream = null;
    window.d_stopwatchInterval = null;
    window.d_startTime = 0;
    window.d_accumulatedTime = 0;
    window.d_isRunning = false;
    window.d_wakeLock = null; 
    window.d_warning55Shown = false; 
    window.d_retryIntervalId = null; // ID интревала для бесконечного ретрая отправки
    window.d_jobsHistory = []; // Массив всех записей за сессию (12ч)
}

// НОВОЕ: Инициализация IndexedDB для спасения аудиофайлов врача при лагах интернета
const AUDIO_CACHE_TTL_MS = 10 * 60 * 1000; // 10 минут

window.initAudioDB = function() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open("DictumBackupDB", 1);
        request.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains("cached_audio")) {
                db.createObjectStore("cached_audio", { keyPath: "id" });
            }
        };
        request.onsuccess = (e) => resolve(e.target.result);
        request.onerror = (e) => reject(e.target.error);
    });
};

window.saveAudioToLocalStorageCache = async function(audioBlob, instruction, hasConsent) {
    try {
        const db = await window.initAudioDB();
        const tx = db.transaction("cached_audio", "readwrite");
        const store = tx.objectStore("cached_audio");

        const existing = await new Promise((resolve, reject) => {
            const req = store.get("pending_upload");
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        if (existing?.timestamp && Date.now() - existing.timestamp > AUDIO_CACHE_TTL_MS) {
            await new Promise((resolve, reject) => {
                const req = store.delete("pending_upload");
                req.onsuccess = () => resolve();
                req.onerror = () => reject(req.error);
            });
        }

        await new Promise((resolve, reject) => {
            const req = store.put({
                id: "pending_upload",
                blob: audioBlob,
                instruction: instruction,
                hasConsent: hasConsent,
                timestamp: Date.now()
            });
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        });
        console.log("[IndexedDB] Audio binary saved to offline browser cache.");
    } catch (e) {
        console.error("[IndexedDB] Cache save failed:", e);
    }
};

window.clearAudioFromLocalCache = async function() {
    try {
        const db = await window.initAudioDB();
        const tx = db.transaction("cached_audio", "readwrite");
        await tx.objectStore("cached_audio").delete("pending_upload");
        console.log("[IndexedDB] Local cache cleared after successful upload.");
    } catch (e) {}
};

window.requestWakeLock = async function() {
    try {
        if ('wakeLock' in navigator) {
            window.d_wakeLock = await navigator.wakeLock.request('screen');
            console.log('[WakeLock] Screen locked');
        }
    } catch (err) {}
};

window.releaseWakeLock = function() {
    if (window.d_wakeLock !== null) {
        window.d_wakeLock.release();
        window.d_wakeLock = null;
    }
};

document.addEventListener('visibilitychange', async () => {
    if (window.d_wakeLock !== null && document.visibilityState === 'visible' && window.d_isRunning) {
        await window.requestWakeLock();
    }
});

// ТОЧЕЧНЫЙ ФИКС: Исправлен нативный синтаксис IndexedDB, чтобы скрипт не падал при загрузке
window.checkAndUploadCachedAudioOnLoad = async function() {
    try {
        const db = await window.initAudioDB();
        const tx = db.transaction("cached_audio", "readonly");
        const store = tx.objectStore("cached_audio");
        const request = store.get("pending_upload"); // Оставляем объект запроса

        request.onsuccess = async (e) => {
            const cached = e.target.result;
            if (!cached) {
                window.fetchHistory();
                return;
            }

            const age = Date.now() - (cached.timestamp || 0);
            if (!cached.timestamp || age > AUDIO_CACHE_TTL_MS) {
                await window.clearAudioFromLocalCache();
                console.log("[IndexedDB] Expired audio cache removed (TTL 10 min).");
                window.fetchHistory();
                return;
            }

            alert("Обнаружена неотправленная запись! Возможно, страница была обновлена во время отправки. Система сейчас автоматически возобновит загрузку аудиофайла.");
            window.executeUploadWorkflow(cached.blob, cached.instruction, cached.hasConsent || false);
        };

        request.onerror = () => {
            window.fetchHistory();
        };
    } catch (e) {
        window.fetchHistory();
    }
};

// ТОЧЕЧНЫЙ ФИКС: Добавлен setTimeout для Баббла и проверка статуса queued
window.fetchLatestResult = async function() {
    try {
        const response = await fetch('https://api.dictum.kz/jobs/latest', {
            credentials: 'include'
        });
        if (response.ok) {
            const data = await response.json();
            if (data.status === 'done' && data.result_text) {
                // Даем Бабблу 400мс раскочегариться после рефреша страницы
                setTimeout(() => {
                    if (typeof bubble_fn_save_text === 'function') {
                        bubble_fn_save_text(data.result_text);
                    }
                }, 400);
            } else if (data.status && (data.status.startsWith('processing') || data.status === 'queued')) {
                window.pollForResults(data.job_id);
            }
        }
    } catch (e) {}
};

// История сессии: загрузка всех записей за последние 12 часов
window.fetchHistory = async function() {
    try {
        const response = await fetch('https://api.dictum.kz/jobs/history', {
            credentials: 'include'
        });
        if (!response.ok) return;

        const data = await response.json();
        window.d_jobsHistory = data;

        const ids = data.map(j => j.job_id);
        const labels = data.map(j => {
            const d = new Date(j.created_at);
            return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        });

        setTimeout(() => {
            if (typeof bubble_fn_history_ids === 'function') bubble_fn_history_ids(ids);
            if (typeof bubble_fn_history_labels === 'function') bubble_fn_history_labels(labels);
        }, 400);

        // Загружаем самую свежую завершённую запись в редактор
        const latestDone = data.find(j => j.status === 'done' && j.result_text);
        if (latestDone) {
            setTimeout(() => {
                if (typeof bubble_fn_save_text === 'function') bubble_fn_save_text(latestDone.result_text);
            }, 400);
        } else {
            // Если свежая запись ещё обрабатывается — подписываемся на поллинг
            const processing = data.find(j => j.status && (j.status.startsWith('processing') || j.status === 'queued'));
            if (processing) window.pollForResults(processing.job_id);
        }
    } catch (e) {
        console.error('[fetchHistory] Error:', e);
    }
};

// Выбор конкретной записи из истории по job_id (вызывается из Bubble)
window.selectJob = function(jobId) {
    const job = window.d_jobsHistory.find(j => j.job_id === jobId);
    if (job && job.result_text) {
        if (typeof bubble_fn_save_text === 'function') bubble_fn_save_text(job.result_text);
    }
};

window.initRestore = () => {
    let attempts = 0;
    const interval = setInterval(() => {
        attempts++;
        if (typeof bubble_fn_save_text === 'function') {
            clearInterval(interval);
            window.checkAndUploadCachedAudioOnLoad(); // Проверяем кэш перед базой
        } else if (attempts > 100) {
            clearInterval(interval);
        }
    }, 50);
};
window.initRestore();

window.updateDisplay = function() {
    let totalMs = window.d_accumulatedTime;
    if (window.d_isRunning) totalMs += (Date.now() - window.d_startTime);
    const totalSeconds = Math.floor(totalMs / 1000);
    const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
    const seconds = (totalSeconds % 60).toString().padStart(2, '0');
    
    const timerDisplay = document.getElementById('timer_display');
    if (timerDisplay) timerDisplay.innerText = `${minutes}:${seconds}`;

    if (totalSeconds >= 3300 && !window.d_warning55Shown) {
        window.d_warning55Shown = true;
        setTimeout(() => alert("Внимание! Запись длится уже 55 минут. Рекомендуется завершить её в ближайшее время, иначе файл превысит допустимый системой размер."), 10);
    }
};

window.startTimer = function() {
    if (window.d_isRunning) return;
    window.d_startTime = Date.now();
    window.d_isRunning = true;
    window.d_stopwatchInterval = setInterval(window.updateDisplay, 200);
};

window.pauseTimer = function() {
    if (!window.d_isRunning) return;
    window.d_accumulatedTime += Date.now() - window.d_startTime;
    window.d_isRunning = false;
    clearInterval(window.d_stopwatchInterval);
};

window.stopAndResetTimer = function() {
    if (window.d_isRunning) window.d_accumulatedTime += Date.now() - window.d_startTime;
    window.d_isRunning = false;
    clearInterval(window.d_stopwatchInterval);
    const finalDuration = window.d_accumulatedTime;
    window.d_startTime = 0;
    window.d_accumulatedTime = 0;
    window.d_warning55Shown = false;
    window.updateDisplay();
    return finalDuration;
};

window.getDurationSec = function() {
    let total = window.d_accumulatedTime;
    if (window.d_isRunning) total += (Date.now() - window.d_startTime);
    return total / 1000;
};

window.sendProgressToBubble = function(percent) {
    if (typeof bubble_fn_progress === 'function') bubble_fn_progress(percent);
};

window.startRecording = async () => {
    try {
        window.d_audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        window.d_mediaRecorder = new MediaRecorder(window.d_audioStream);
        window.d_audioChunks = [];
        
        window.startTimer();
        window.requestWakeLock();
        
        window.d_mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) window.d_audioChunks.push(e.data); };
        window.d_mediaRecorder.start();
        window.sendProgressToBubble(0); 
    } catch (err) {
        alert("Не удалось запустить микрофон. Проверьте настройки устройства.");
    }
};

window.pauseRecording = () => { 
    if (window.d_mediaRecorder && window.d_mediaRecorder.state === "recording") { 
        window.d_mediaRecorder.pause(); 
        window.pauseTimer(); 
        window.releaseWakeLock();
    } 
};

window.resumeRecording = () => { 
    if (window.d_mediaRecorder && window.d_mediaRecorder.state === "paused") { 
        window.d_mediaRecorder.resume(); 
        window.startTimer(); 
        window.requestWakeLock();
    } 
};

window.cancelRecording = () => { 
    if (window.d_mediaRecorder) { 
        window.d_mediaRecorder.stop(); 
        window.stopAndResetTimer(); 
        window.sendProgressToBubble(0); 
        window.releaseWakeLock();
        window.clearAudioFromLocalCache();
    } 
};

// НОВОЕ: Обособленный воркфлоу отправки аудио с бесконечным циклом повторения (Retry) при сбое сети
window.executeUploadWorkflow = async function(audioBlob, userPrompt, hasConsent) {
    if (window.d_retryIntervalId) clearInterval(window.d_retryIntervalId);

    let isAlertShown = false;

    const attemptUpload = async () => {
        try {
            window.sendProgressToBubble(3);
            
            // Пробуем взять токен загрузки
            const tokenResponse = await fetch('https://api.dictum.kz/auth/token', { 
                credentials: 'include'
            });

            if (!tokenResponse.ok) {
                if (tokenResponse.status === 402) {
                    clearInterval(window.d_retryIntervalId);
                    alert("Доступ заблокирован: У вас нет активной подписки!");
                    window.clearAudioFromLocalCache();
                    window.sendProgressToBubble(0);
                    return;
                }
                throw new Error("Auth token failure");
            }
            
            const tokenData = await tokenResponse.json();
            const formData = new FormData();
            formData.append('file', audioBlob, 'record.wav');
            formData.append('user_instruction', userPrompt); 
            
            // Явно приводим к строке, чтобы FastAPI (Python) 100% правильно понял значение
            formData.append('patient_consent', hasConsent ? 'true' : 'false');

            window.sendProgressToBubble(5);

            // Шлем файл на сервер
            const response = await fetch('https://api.dictum.kz/upload', {
                method: 'POST',
                headers: {
                    'x-upload-token': tokenData.token
                },
                credentials: 'include',
                body: formData
            });

            if (!response.ok) {
                 const errData = await response.json().catch(() => null);
                 let msg = (errData && errData.detail) ? errData.detail : "Сервер отклонил файл.";
                 clearInterval(window.d_retryIntervalId);
                 alert(msg);
                 window.sendProgressToBubble(0);
                 return;
            }
            
            const result = await response.json();
            
            // Если мы тут — загрузка прошла успешно! Очищаем интервал и локальный кэш
            clearInterval(window.d_retryIntervalId);
            window.d_retryIntervalId = null;
            await window.clearAudioFromLocalCache();
            
            if (result.status === "queued") {
                window.pollForResults(result.job_id);
            }

        } catch (err) {
            console.warn("[Network Retry] Failed to connect. Retrying in 5s...", err);
            window.sendProgressToBubble(1); // Индикатор режима ожидания сети (чуть дергаем полосу)
            
            if (!isAlertShown) {
                isAlertShown = true;
                alert("Проблемы с интернетом! Диктум сохранил вашу запись в безопасный локальный кэш браузера. \n\nПриложение перешло в режим ожидания и автоматически отправит запись на сервер, как только сеть восстановится. Пожалуйста, не закрывайте вкладку.");
            }
        }
    };

    // Стартуем первую попытку сразу, а если падает — ставим цикл на каждые 5 сек
    await attemptUpload();
    if (window.clearAudioFromLocalCache) { 
        // Если кэш все еще на месте — значит произошел catch сети, запускаем таймер
        const dbCheck = await window.initAudioDB();
        const checkTx = dbCheck.transaction("cached_audio", "readonly");
        const checkReq = await checkTx.objectStore("cached_audio").get("pending_upload");
        checkReq.onsuccess = () => {
            if (checkReq.result && !window.d_retryIntervalId) {
                window.d_retryIntervalId = setInterval(attemptUpload, 5000);
            }
        };
    }
};

window.stopRecording = async () => {
    if (!window.d_mediaRecorder) return;
    const durationSec = window.getDurationSec();
    window.pauseTimer(); 
    window.releaseWakeLock();

    window.d_mediaRecorder.onstop = async () => {
        if(window.d_audioStream) window.d_audioStream.getTracks().forEach(t => t.stop());
        const audioBlob = new Blob(window.d_audioChunks, { type: 'audio/wav' });

        if (audioBlob.size / 1024 / 1024 > 40) { alert("Файл слишком большой (>40MB)"); window.stopAndResetTimer(); return; }
        if (durationSec > 3600) { alert("Запись слишком длинная (>1ч)"); window.stopAndResetTimer(); return; }

        let userPrompt = "";
        const inputElem = document.getElementById('user_prompt_input');
        if (inputElem && inputElem.value) userPrompt = inputElem.value;

        // Bubble вешает ID на внешний div. Ищем сам input внутри него.
        const consentWrapper = document.getElementById('patient_consent_checkbox');
        const consentInput = consentWrapper ? consentWrapper.querySelector('input[type="checkbox"]') : null;
        const hasConsent = consentInput ? consentInput.checked : false;

        // МГНОВЕННО СТРАХУЕМСЯ: ложим запись в IndexedDB перед началом сетевых запросов
        await window.saveAudioToLocalStorageCache(audioBlob, userPrompt, hasConsent);
        
        window.stopAndResetTimer();
        
        // Запускаем отказоустойчивый процесс отправки
        window.executeUploadWorkflow(audioBlob, userPrompt, hasConsent);
    };
    window.d_mediaRecorder.stop();
};

window.pollForResults = async function(jobId) {
    const statusUrl = `https://api.dictum.kz/status/${jobId}`;
    let attempts = 0;
    window.sendProgressToBubble(10); 

    const interval = setInterval(async () => {
        attempts++;
        try {
            const response = await fetch(statusUrl, {
                credentials: 'include'
            });
            if (!response.ok) {
                if (response.status === 401 || response.status === 403 || response.status === 410) {
                    clearInterval(interval);
                    window.sendProgressToBubble(0);
                    return;
                }
            }

            const data = await response.json();
            switch (data.status) {
                case "processing_upload": window.sendProgressToBubble(20); break;
                case "processing_validation": window.sendProgressToBubble(30); break;
                case "processing_compression": window.sendProgressToBubble(45); break;
                case "processing_transcription": window.sendProgressToBubble(65); break;
                case "processing_llm": window.sendProgressToBubble(85); break;
                case "done":
                    clearInterval(interval);
                    window.sendProgressToBubble(100);
                    window.fetchHistory();
                    if (typeof bubble_fn_save_text === 'function') bubble_fn_save_text(data.result_text);
                    break;
                case "error":
                    clearInterval(interval);
                    window.sendProgressToBubble(0);
                    alert("Произошла ошибка при обработке: " + (data.result_text || "Попробуйте еще раз."));
                    break;
            }
            if (attempts > 360) { clearInterval(interval); window.sendProgressToBubble(0); } 
        } catch (e) {}
    }, 2000);
};
</script>