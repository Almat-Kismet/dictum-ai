<script>
const log = (msg) => console.log(`[DICTUM-AUTH] ${msg}`);

// Регулярное выражение для проверки сложности пароля на фронтенде
window.validatePasswordPolicy = function(password) {
    const regex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#])[A-Za-z\d@$!%*?&#]{8,}$/;
    return regex.test(password);
};

window.isTokenValid = function(token) {
    if (!token) return false;
    try {
        const base64Url = token.split('.')[1];
        const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
        const jsonPayload = decodeURIComponent(atob(base64).split('').map(function(c) {
            return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
        }).join(''));
        const payload = JSON.parse(jsonPayload);
        return (Date.now() / 1000) < payload.exp;
    } catch (e) {
        return false;
    }
};

window.callBubble = (fnName, value, maxAttempts = 100) => {
    let attempts = 0;
    const interval = setInterval(() => {
        attempts++;
        const fn = window[fnName];
        if (typeof fn === 'function') {
            fn(value);
            clearInterval(interval);
        } else if (attempts > maxAttempts) {
            log(`Error: ${fnName} is not ready.`);
            clearInterval(interval);
        }
    }, 50);
};

window.syncAuthStatus = () => {
    // ИСПРАВЛЕНО: Если висит флаг обязательной смены пароля, жестко держим этот статус
    if (localStorage.getItem('requires_password_change') === 'true') {
        log("Syncing status... Target: change_password_required");
        window.callBubble('bubble_fn_auth_status', "change_password_required");
        return;
    }

    const accessToken = localStorage.getItem('access_token');
    const preAuthToken = localStorage.getItem('pre_auth_token');
    let isLoggedIn = localStorage.getItem('is_logged_in') === 'true';
    let authStatus = isLoggedIn ? "true" : "false";

    if (isLoggedIn && !window.isTokenValid(accessToken)) {
        log("Token expired! Forcing local logout.");
        localStorage.clear();
        localStorage.setItem('is_logged_in', 'false');
        isLoggedIn = false;
        authStatus = "false";
    } else if (!isLoggedIn && preAuthToken && window.isTokenValid(preAuthToken)) {
        authStatus = "2fa";
    } else if (preAuthToken && !window.isTokenValid(preAuthToken)) {
        localStorage.removeItem('pre_auth_token');
    }

    log(`Syncing status... Target: ${authStatus}`);
    window.callBubble('bubble_fn_auth_status', authStatus);
};

window.apiLogin = async (email, password) => {
    log("Starting login...");
    try {
        const response = await fetch('https://api.dictum.kz/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ username: email, password: password })
        });

        if (response.status === 423) {
            alert("Слишком много неудачных попыток. Попробуйте через 15 минут");
            return "error";
        }

        if (!response.ok) {
            const err = await response.json().catch(() => ({detail: "Login failed"}));
            throw new Error(err.detail || "Неверный логин или пароль");
        }

        const data = await response.json();

        if (data.status === "2fa_required" && data.pre_auth_token) {
            localStorage.removeItem('access_token');
            localStorage.removeItem('user_id');
            localStorage.setItem('pre_auth_token', data.pre_auth_token);
            localStorage.setItem('is_logged_in', 'false');
            window.callBubble('bubble_fn_auth_status', "2fa");
            log("2FA required. Waiting for code verification.");
            return "2fa";
        }

        throw new Error("Некорректный ответ сервера при авторизации");
    } catch (err) {
        alert(err.message);
        return "error";
    }
};

window.apiRegister = async (email, password, fullName) => {
    log("Starting registration via Admin panel context...");
    
    if (!window.validatePasswordPolicy(password)) {
        alert("Пароль не соответствует требованиям безопасности!\n\nТребования:\n- Длина не менее 8 символов\n- Хотя бы одна цифра\n- Хотя бы одна заглавная буква\n- Хотя бы один специальный символ (@$!%*?&#)");
        return "error";
    }

    try {
        const response = await fetch('https://api.dictum.kz/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email.trim(), password: password, full_name: fullName.trim() })
        });
        
        if (!response.ok) {
            const error = await response.json().catch(() => ({detail: "Reg failed"}));
            throw new Error(error.detail || "Ошибка регистрации");
        }
        
        // ИСПРАВЛЕНО: Так как регистрация административная, мы не логиним текущую сессию автоматически
        alert("Врач успешно зарегистрирован в системе Dictum AI.");
        return "success";
    } catch (err) {
        alert(err.message);
        return "error";
    }
};

// НОВОЕ: Маскировка IP для приватности в UI
window.maskIPAddress = function(ip) {
    if (!ip) return '***';
    const parts = String(ip).split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.*.*`;
    const v6 = String(ip).split(':');
    if (v6.length > 2) return `${v6[0]}:${v6[1]}:*:*:*:*`;
    return '***';
};

// НОВОЕ: Функция рендеринга окна выбора сессий при превышении лимита устройств
window.showSessionLimitModal = function(activeSessions, verificationCode) {
    const oldModal = document.getElementById('dictum-session-modal');
    if (oldModal) oldModal.remove();

    const modalOverlay = document.createElement('div');
    modalOverlay.id = 'dictum-session-modal';
    modalOverlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.6);display:flex;justify-content:center;align-items:center;z-index:99999;font-family:sans-serif;padding:20px;box-sizing:border-box;';

    const modalBox = document.createElement('div');
    modalBox.style.cssText = 'background:white;padding:24px;border-radius:16px;max-width:450px;width:100%;box-shadow:0 10px 25px rgba(0,0,0,0.15);box-sizing:border-box;';

    const title = document.createElement('h3');
    title.style.cssText = 'margin-top:0;margin-bottom:8px;color:#1f2d3d;font-size:18px;';
    title.textContent = 'Превышен лимит устройств';

    const description = document.createElement('p');
    description.style.cssText = 'font-size:14px;color:#5a6e85;margin-bottom:16px;line-height:1.4;';
    description.textContent = 'Вы уже вошли в аккаунт с других устройств. Чтобы войти здесь, выберите сессию, которую необходимо завершить:';

    const sessionsList = document.createElement('div');
    sessionsList.style.cssText = 'max-height:280px;overflow-y:auto;margin-bottom:16px;padding-right:4px;';

    activeSessions.forEach(session => {
        const date = new Date(session.created_at).toLocaleString('ru-RU', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

        const card = document.createElement('div');
        card.style.cssText = 'background:#f4f6f9;padding:12px;border-radius:8px;margin-bottom:12px;display:flex;flex-direction:column;gap:4px;border:1px solid #e1e4e8;';

        const uaSpan = document.createElement('span');
        uaSpan.style.cssText = 'font-size:14px;font-weight:bold;color:#1f2d3d;word-break:break-word;';
        uaSpan.textContent = session.user_agent || 'Unknown device';

        const metaSpan = document.createElement('span');
        metaSpan.style.cssText = 'font-size:12px;color:#5a6e85;';
        metaSpan.textContent = `IP: ${window.maskIPAddress(session.ip_address)} — Активен с ${date}`;

        const kickBtn = document.createElement('button');
        kickBtn.dataset.action = 'kick-session';
        kickBtn.dataset.sessionId = session.id;
        kickBtn.style.cssText = 'margin-top:6px;background:#ef4444;color:white;border:none;padding:8px 12px;border-radius:6px;cursor:pointer;font-size:12px;font-weight:600;';
        kickBtn.textContent = 'Завершить эту сессию';

        card.appendChild(uaSpan);
        card.appendChild(metaSpan);
        card.appendChild(kickBtn);
        sessionsList.appendChild(card);
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.dataset.action = 'cancel-modal';
    cancelBtn.style.cssText = 'width:100%;background:#e1e4e8;color:#4a5568;border:none;padding:10px;border-radius:8px;cursor:pointer;font-size:14px;font-weight:600;';
    cancelBtn.textContent = 'Отмена';

    modalBox.appendChild(title);
    modalBox.appendChild(description);
    modalBox.appendChild(sessionsList);
    modalBox.appendChild(cancelBtn);
    modalOverlay.appendChild(modalBox);

    modalOverlay.addEventListener('click', (e) => {
        const kickBtn = e.target.closest('[data-action="kick-session"]');
        if (kickBtn) {
            window.apiKickAndRetry(kickBtn.dataset.sessionId, verificationCode);
            return;
        }
        if (e.target.closest('[data-action="cancel-modal"]')) {
            modalOverlay.remove();
        }
    });

    document.body.appendChild(modalOverlay);
};

// НОВОЕ: Вспомогательная функция отправки повторного запроса с ID удаляемой сессии
window.apiKickAndRetry = async (kickSessionId, code) => {
    const modal = document.getElementById('dictum-session-modal');
    if (modal) modal.remove();
    log(`Kicking session ${kickSessionId} and retrying verification...`);
    await window.apiVerify2FA(code, kickSessionId);
};

window.apiVerify2FA = async (code, kickSessionId = null) => {
    log("Verifying 2FA code...");
    const preAuthToken = localStorage.getItem('pre_auth_token');
    if (!preAuthToken) {
        alert("Сессия подтверждения истекла. Выполните вход заново.");
        return "error";
    }

    try {
        const bodyData = { code: String(code).trim() };
        if (kickSessionId) {
            bodyData.kick_session_id = kickSessionId;
        }

        const response = await fetch('https://api.dictum.kz/auth/verify-2fa', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${preAuthToken}`
            },
            body: JSON.stringify(bodyData)
        });

        if (response.status === 423) {
            alert("Слишком много неудачных попыток. Попробуйте через 15 минут");
            return "error";
        }

        // БЕЗОПАСНЫЙ ПАРСИНГ: Защита от HTML-страниц (ошибок 502/504) вместо JSON
        let data;
        try {
            data = await response.json();
        } catch (e) {
            alert("Сервер временно недоступен (ошибка авторизации). Пожалуйста, попробуйте позже.");
            return "error";
        }

        // ИСПРАВЛЕНО: Обработка превышения лимита сессий с выводом списка устройств
        if (response.status === 200 && data.status === "session_limit_exceeded") {
            window.showSessionLimitModal(data.active_sessions, code);
            return "session_limit_exceeded";
        }

        if (!response.ok) {
            throw new Error(data.detail || "Неверный код подтверждения");
        }

        localStorage.removeItem('pre_auth_token');
        localStorage.setItem('is_logged_in', 'true');
        if (data.access_token) {
            localStorage.setItem('access_token', data.access_token);
            try {
                const payload = JSON.parse(atob(data.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
                if (payload.sub) localStorage.setItem('user_id', payload.sub);
            } catch (e) {
                log("Warning: Failed to parse access token payload.");
            }
        }

        // ИСПРАВЛЕНО: Выставляем жесткий флаг для syncAuthStatus, чтобы статус не сбрасывался в "true"
        if (data.is_temporary_password === true) {
            localStorage.setItem('requires_password_change', 'true');
            window.callBubble('bubble_fn_auth_status', "change_password_required");
        } else {
            localStorage.removeItem('requires_password_change');
            window.callBubble('bubble_fn_auth_status', "true");
        }

        window.syncAuthStatus();
        window.apiCheckSubscription();
        return "success";
    } catch (err) {
        alert(err.message);
        return "error";
    }
};

window.apiChangePassword = async (oldPassword, newPassword) => {
    log("Changing temporary password...");
    if (!window.validatePasswordPolicy(newPassword)) {
        alert("Новый пароль слишком легкий!\n\nТребования:\n- От 8 символов и длиннее\n- Цифра (0-9)\n- Заглавная буква (A-Z)\n- Спецсимвол (@$!%*?&#)");
        return "error";
    }

    try {
        const token = localStorage.getItem('access_token');
        const response = await fetch('https://api.dictum.kz/auth/change-password', {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ old_password: oldPassword, new_password: newPassword })
        });

        if (!response.ok) {
            const err = await response.json().catch(() => ({detail: "Password change failed"}));
            throw new Error(err.detail || "Не удалось изменить пароль.");
        }

        // ИСПРАВЛЕНО: Снимаем жесткий локальный блок, так как пароль успешно обновлен
        localStorage.removeItem('requires_password_change');
        alert("Пароль успешно изменен! Теперь вы можете полноценно использовать систему.");
        window.callBubble('bubble_fn_auth_status', "true");
        window.syncAuthStatus();
        return "success";
    } catch (err) {
        alert(err.message);
        return "error";
    }
};

window.apiCheckSubscription = async () => {
    const token = localStorage.getItem('access_token');
    if (!token) return;

    try {
        const response = await fetch('https://api.dictum.kz/auth/subscription_status', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (response.ok) {
            const data = await response.json();
            let subAttempts = 0;
            const subInterval = setInterval(() => {
                subAttempts++;
                if (typeof bubble_fn_subscription_status === 'function') {
                    bubble_fn_subscription_status(data.status);
                    clearInterval(subInterval);
                } else if (subAttempts > 50) clearInterval(subInterval);
            }, 50);
        }
    } catch (e) {
        console.error("Sub check error:", e);
    }
};

window.apiLogout = async () => {
    log("Logging out...");
    try {
        const token = localStorage.getItem('access_token');
        await fetch('https://api.dictum.kz/auth/logout', { 
            method: 'POST',
            headers: token ? { 'Authorization': `Bearer ${token}` } : {}
        });
    } catch(e) {}
    
    localStorage.clear();
    localStorage.setItem('is_logged_in', 'false');
    localStorage.removeItem('requires_password_change');
    
    if (typeof bubble_fn_auth_status === 'function') bubble_fn_auth_status("false");
    window.syncAuthStatus();
    return "success";
};

window.apiDeleteAccount = async () => {
    const confirmDelete = confirm("Вы уверены, что хотите навсегда удалить свой аккаунт? Это действие необратимо.");
    if (!confirmDelete) return "cancelled";

    log("Deleting account...");
    try {
        const token = localStorage.getItem('access_token');
        if (!token) throw new Error("Нет доступа");

        const response = await fetch('https://api.dictum.kz/auth/me', { 
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });

        if (!response.ok) throw new Error("Ошибка при удалении аккаунта");

        localStorage.clear();
        localStorage.setItem('is_logged_in', 'false');
        localStorage.removeItem('requires_password_change');
        if (typeof bubble_fn_auth_status === 'function') bubble_fn_auth_status("false");
        window.syncAuthStatus();
        
        alert("Ваш аккаунт был успешно удален.");
        return "success";
    } catch(err) {
        alert(err.message);
        return "error";
    }
};

window.syncAuthStatus();
setTimeout(window.apiCheckSubscription, 500);
</script>