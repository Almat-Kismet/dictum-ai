    window.d_mediaRecorder = null;\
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
    window.d_wakeLock = null; // Для управления экраном
    window.d_warning55Shown = false; // Флаг для варнинга о 55 минутах
}

// НОВОЕ: Управление невыключением экрана (Wake Lock API)
window.requestWakeLock = async function() {
    try {
        if ('wakeLock' in navigator) {
            window.d_wakeLock = await navigator.wakeLock.request('screen');
            console.log('[WakeLock] Screen is locked to stay awake');
        }
    } catch (err) {
        console.warn(`[WakeLock] Failed: ${err.message}`);
    }
};

window.releaseWakeLock = function() {
    if (window.d_wakeLock !== null) {
        window.d_wakeLock.release();
        window.d_wakeLock = null;
        console.log('[WakeLock] Released');
    }
};

// Если юзер свернул браузер и развернул - нужно перезахватить WakeLock
document.addEventListener('visibilitychange', async () => {
    if (window.d_wakeLock !== null && document.visibilityState === 'visible' && window.d_isRunning) {
        await window.requestWakeLock();
    }
});

// НОВОЕ: Восстановление последнего результата (до 12 часов)
window.fetchLatestResult = async function() {
    const token = localStorage.getItem('access_token');
    if (!token) return; // Если не залогинен - ничего не делаем

    try {
        const response = await fetch('https://api.dictum.kz/jobs/latest', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (response.ok) {
            const data = await response.json();
            
            if (data.status === 'done' && data.result_text) {
                // Пушим сохраненный текст в Баббл, чтобы он положил его в Custom State
                if (typeof bubble_fn_save_text === 'function') {
                    bubble_fn_save_text(data.result_text);
                    console.log("[Restore] Successfully restored latest text to Bubble state.");
                }
            } else if (data.status && data.status.startsWith('processing')) {
                // Если юзер обновил страницу прямо во время загрузки/обработки - продолжаем следить!
                window.pollForResults(data.job_id);
            }
        }
    } catch (e) {
        console.error("[Restore] Error fetching latest job:", e);
    }
};

// Агрессивно ждем загрузки Баббла и сразу пытаемся восстановить текст
window.initRestore = () => {
    let attempts = 0;
    const interval = setInterval(() => {
        attempts++;
        if (typeof bubble_fn_save_text === 'function') {
            clearInterval(interval);
            window.fetchLatestResult();
        } else if (attempts > 100) {
            clearInterval(interval);
        }
    }, 50);
};
// Запускаем при загрузке скрипта
window.initRestore();


window.updateDisplay = function() {
    let totalMs = window.d_accumulatedTime;
    if (window.d_isRunning) totalMs += (Date.now() - window.d_startTime);
    const totalSeconds = Math.floor(totalMs / 1000);
    const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
    const seconds = (totalSeconds % 60).toString().padStart(2, '0');
    
    const timerDisplay = document.getElementById('timer_display');
    if (timerDisplay) {
        timerDisplay.innerText = `${minutes}:${seconds}`;
    }

    // НОВОЕ: Предупреждение на 55 минуте (3300 секунд)
    if (totalSeconds >= 3300 && !window.d_warning55Shown) {
        window.d_warning55Shown = true;
        // setTimeout чтобы не блокировать отрисовку цифр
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
    window.d_warning55Shown = false; // Сбрасываем флаг предупреждения
    window.updateDisplay(); // Обнуляем визуально
    return finalDuration;
};

window.getDurationSec = function() {
    let total = window.d_accumulatedTime;
    if (window.d_isRunning) total += (Date.now() - window.d_startTime);
    return total / 1000;
};

window.sendProgressToBubble = function(percent) {
    if (typeof bubble_fn_progress === 'function') {
        bubble_fn_progress(percent);
    }
};

window.checkMicrophonePermission = async function() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach(track => track.stop());
        return true;
    } catch (err) {
        console.warn("Microphone access denied or error:", err);
        return false;
    }
};

window.startRecording = async () => {
    const hasPermission = await window.checkMicrophonePermission();
    if (!hasPermission) {
        alert("Пожалуйста, разрешите доступ к микрофону в настройках вашего браузера.");
        return;
    }

    try {
        window.d_audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        window.d_mediaRecorder = new MediaRecorder(window.d_audioStream);
        window.d_audioChunks = [];
        
        window.startTimer();
        window.requestWakeLock(); // Включаем удержание экрана
        
        window.d_mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) window.d_audioChunks.push(e.data); };
        window.d_mediaRecorder.start();
        window.sendProgressToBubble(0); 
    } catch (err) {
        console.error(err);
        alert("Не удалось запустить микрофон. Проверьте настройки устройства.");
    }
};

window.pauseRecording = () => { 
    if (window.d_mediaRecorder && window.d_mediaRecorder.state === "recording") { 
        window.d_mediaRecorder.pause(); 
        window.pauseTimer(); 
        window.releaseWakeLock(); // Снимаем удержание экрана на паузе
    } 
};

window.resumeRecording = () => { 
    if (window.d_mediaRecorder && window.d_mediaRecorder.state === "paused") { 
        window.d_mediaRecorder.resume(); 
        window.startTimer(); 
        window.requestWakeLock(); // Снова включаем удержание
    } 
};

window.cancelRecording = () => { 
    if (window.d_mediaRecorder) { 
        window.d_mediaRecorder.stop(); 
        window.stopAndResetTimer(); 
        window.sendProgressToBubble(0); 
        window.releaseWakeLock(); // Снимаем удержание
    } 
};

window.pollForResults = async function(jobId) {
    const statusUrl = `https://api.dictum.kz/status/${jobId}`;
    let attempts = 0;
    window.sendProgressToBubble(10); 

    const interval = setInterval(async () => {
        attempts++;
        try {
            const token = localStorage.getItem('access_token');
            if (!token) {
                clearInterval(interval);
                alert("Ошибка авторизации. Сделайте логаут и зайдите заново.");
                return;
            }

            const response = await fetch(statusUrl, { 
                headers: { 'Authorization': `Bearer ${token}` } 
            });
            
            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                const errMsg = errorData.detail || "Неизвестная ошибка сервера";
                
                if (response.status === 401) {
                    clearInterval(interval);
                    alert("Сессия истекла (401). Пожалуйста, выйдите и зайдите заново.");
                    window.sendProgressToBubble(0);
                    return;
                }
                
                if (response.status === 403 || response.status === 410) {
                    clearInterval(interval);
                    alert("Ошибка: " + errMsg);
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
                    if (typeof bubble_fn_save_text === 'function') {
                        bubble_fn_save_text(data.result_text);
                    }
                    break;
                case "error":
                    clearInterval(interval);
                    window.sendProgressToBubble(0);
                    alert("Произошла ошибка при обработке: " + (data.result_text || "Попробуйте еще раз."));
                    break;
            }
            
            if (attempts > 360) {
                clearInterval(interval);
                window.sendProgressToBubble(0);
            } 

        } catch (e) { console.error("Polling error:", e); }
    }, 2000);
};

window.stopRecording = async () => {
    if (!window.d_mediaRecorder) return;
    const durationSec = window.getDurationSec();
    window.pauseTimer(); 
    window.releaseWakeLock(); // Снимаем удержание экрана

    window.d_mediaRecorder.onstop = async () => {
        if(window.d_audioStream) window.d_audioStream.getTracks().forEach(t => t.stop());
        const audioBlob = new Blob(window.d_audioChunks, { type: 'audio/wav' });

        if (audioBlob.size / 1024 / 1024 > 40) { alert("Файл слишком большой (>40MB)"); window.stopAndResetTimer(); return; }
        if (durationSec > 3600) { alert("Запись слишком длинная (>1ч)"); window.stopAndResetTimer(); return; }

        window.sendProgressToBubble(5);

        let userPrompt = "";
        const inputElem = document.getElementById('user_prompt_input');
        if (inputElem && inputElem.value) {
            userPrompt = inputElem.value;
        }

        try {
            const token = localStorage.getItem('access_token');
            if (!token) {
                alert("Нет токена доступа. Сделайте логаут и войдите заново!");
                window.stopAndResetTimer(); window.sendProgressToBubble(0); return;
            }

            const tokenResponse = await fetch('https://api.dictum.kz/auth/token', { 
                headers: { 'Authorization': `Bearer ${token}` }
            });

            if (!tokenResponse.ok) {
                alert("Ошибка авторизации при запросе токена загрузки. Перезайдите в аккаунт.");
                window.stopAndResetTimer(); window.sendProgressToBubble(0); return;
            }
            const tokenData = await tokenResponse.json();
            
            const formData = new FormData();
            formData.append('file', audioBlob, 'record.wav');
            formData.append('user_instruction', userPrompt); 

            const response = await fetch('https://api.dictum.kz/upload', {
                method: 'POST',
                headers: {
                    'x-upload-token': tokenData.token,
                    'Authorization': `Bearer ${token}` 
                },
                body: formData
            });

            if (!response.ok) {
                 const errData = await response.json().catch(() => null);
                 let msg = "Ошибка отправки файла на сервер.";
                 if (response.status === 422) {
                     msg = "Ошибка валидации данных. Проверьте правильность заполнения формы.";
                 } else if (errData && errData.detail) {
                     msg = errData.detail;
                 }
                 alert(msg);
                 window.stopAndResetTimer(); window.sendProgressToBubble(0); return;
            }
            
            const result = await response.json();
            window.stopAndResetTimer();
            
            if (result.status === "queued") {
                window.pollForResults(result.job_id);
            }

        } catch (err) {
            console.error("Network Error:", err);
            alert("Ошибка сети. Проверьте подключение к интернету.");
            window.stopAndResetTimer();
            window.sendProgressToBubble(0);
        }
    };
    window.d_mediaRecorder.stop();
};
</script>