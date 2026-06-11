<script>
const log = (msg) => console.log(`[DICTUM-AUTH] ${msg}`);

// Новая функция: проверяет не истек ли токен прямо в браузере
window.isTokenValid = function(token) {
    if (!token) return false;
    try {
        const base64Url = token.split('.')[1];
        const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
        const jsonPayload = decodeURIComponent(atob(base64).split('').map(function(c) {
            return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
        }).join(''));
        const payload = JSON.parse(jsonPayload);
        // ЕЕсли текущее время больше, чем время "exp" в токене - он истек
        return (Date.now() / 1000) < payload.exp;
    } catch (e) {
        return false;
    }
};

window.syncAuthStatus = () => {
    const token = localStorage.getItem('access_token');
    let isLoggedIn = localStorage.getItem('is_logged_in') === 'true';

    // Жесткая проверка: если юзер "залогинен", но токен стух - выкидываем его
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
        
        if (typeof bubble_fn_auth_status === 'function') bubble_fn_auth_status("true");
        window.syncAuthStatus();
        
        log("Login success!");
        return "success";
    } catch (err) {
        alert(err.message);
        return "error";
    }
};

window.apiRegister = async (email, password, fullName) => {
    log("Starting registration...");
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
        
        log("Registration success!");
        return "success";
    } catch (err) {
        alert(err.message);
        return "error";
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
</script>