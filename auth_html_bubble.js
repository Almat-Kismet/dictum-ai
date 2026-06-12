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

window.syncAuthStatus = () => {
    const token = localStorage.getItem('access_token');
    let isLoggedIn = localStorage.getItem('is_logged_in') === 'true';

    if (isLoggedIn && !window.isTokenValid(token)) {
        log("Token expired! Forcing local logout.");
        localStorage.clear();
        localStorage.setItem('is_logged_in', 'false');
        isLoggedIn = false;
    }

    log(`Syncing status... Target: ${isLoggedIn}`);

    let attempts = 0;
    const interval = setInterval(() => {
        attempts++;
        if (typeof bubble_fn_auth_status === 'function') {
            bubble_fn_auth_status(isLoggedIn ? "true" : "false");
            log(`Status synced to Bubble: ${isLoggedIn}`);
            clearInterval(interval);
        } else if (attempts > 100) { 
            log("Error: Bubble function not ready.");
            clearInterval(interval);
        }
    }, 50); 
};

window.apiLogin = async (email, password) => {
    log("Starting login...");
    try {
        const response = await fetch('https://api.dictum.kz/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ username: email, password: password })
        });
        
        if (!response.ok) {
            const err = await response.json().catch(() => ({detail: "Login failed"}));
            throw new Error(err.detail || "Неверный логин или пароль");
        }
        
        const data = await response.json();
        
        localStorage.clear();
        localStorage.setItem('is_logged_in', 'true');
        localStorage.setItem('user_id', data.user_id);
        if (data.access_token) localStorage.setItem('access_token', data.access_token);
        
        // НОВОЕ: Обработка временного пароля
        if (data.is_temporary === true) {
            log("Warning: Temporary password detected.");
            let tAttempts = 0;
            const tInterval = setInterval(() => {
                tAttempts++;
                if (typeof bubble_fn_temp_password === 'function') {
                    bubble_fn_temp_password("true"); // Открываем попап смены пароля в Bubble
                    clearInterval(tInterval);
                } else if (tAttempts > 50) clearInterval(tInterval);
            }, 50);
        }

        if (typeof bubble_fn_auth_status === 'function') bubble_fn_auth_status("true");
        window.syncAuthStatus();
        window.apiCheckSubscription(); // Сразу чекаем подписку
        
        log("Login success!");
        return "success";
    } catch (err) {
        alert(err.message);
        return "error";
    }
};

window.apiRegister = async (email, password, fullName) => {
    log("Starting registration...");
    
    // Проверяем политику надежности пароля перед отправкой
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
        
        const data = await response.json();
        
        localStorage.clear();
        localStorage.setItem('is_logged_in', 'true');
        localStorage.setItem('user_id', data.user_id);
        if (data.access_token) localStorage.setItem('access_token', data.access_token);
        
        if (typeof bubble_fn_auth_status === 'function') bubble_fn_auth_status("true");
        window.syncAuthStatus();
        window.apiCheckSubscription();
        
        log("Registration success!");
        return "success";
    } catch (err) {
        alert(err.message);
        return "error";
    }
};

// НОВОЕ: Функция принудительной смены временного пароля врача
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

        alert("Пароль успешно изменен! Теперь вы можете полноценно использовать систему.");
        if (typeof bubble_fn_temp_password === 'function') bubble_fn_temp_password("false");
        return "success";
    } catch (err) {
        alert(err.message);
        return "error";
    }
};

// НОВОЕ: Функция проверки подписки для вызова из Bubble-воркфлоу или при входе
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
                    bubble_fn_subscription_status(data.status); // Передает "active" или "expired" в Баббл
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
// Принудительно проверяем подписку при инициализации элемента
setTimeout(window.apiCheckSubscription, 500);
</script>