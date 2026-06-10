{\rtf1\ansi\ansicpg1251\cocoartf2822
\cocoatextscaling0\cocoaplatform0{\fonttbl\f0\fswiss\fcharset0 Helvetica;}
{\colortbl;\red255\green255\blue255;}
{\*\expandedcolortbl;;}
\paperw11900\paperh16840\margl1440\margr1440\vieww11520\viewh8400\viewkind0
\pard\tx720\tx1440\tx2160\tx2880\tx3600\tx4320\tx5040\tx5760\tx6480\tx7200\tx7920\tx8640\pardirnatural\partightenfactor0

\f0\fs24 \cf0 <script>\
const log = (msg) => console.log(`[DICTUM-AUTH] $\{msg\}`);\
\
// \uc0\u1053 \u1086 \u1074 \u1072 \u1103  \u1092 \u1091 \u1085 \u1082 \u1094 \u1080 \u1103 : \u1087 \u1088 \u1086 \u1074 \u1077 \u1088 \u1103 \u1077 \u1090  \u1085 \u1077  \u1080 \u1089 \u1090 \u1077 \u1082  \u1083 \u1080  \u1090 \u1086 \u1082 \u1077 \u1085  \u1087 \u1088 \u1103 \u1084 \u1086  \u1074  \u1073 \u1088 \u1072 \u1091 \u1079 \u1077 \u1088 \u1077 \
window.isTokenValid = function(token) \{\
    if (!token) return false;\
    try \{\
        const base64Url = token.split('.')[1];\
        const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');\
        const jsonPayload = decodeURIComponent(atob(base64).split('').map(function(c) \{\
            return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);\
        \}).join(''));\
        const payload = JSON.parse(jsonPayload);\
        // \uc0\u1045 \u1089 \u1083 \u1080  \u1090 \u1077 \u1082 \u1091 \u1097 \u1077 \u1077  \u1074 \u1088 \u1077 \u1084 \u1103  \u1073 \u1086 \u1083 \u1100 \u1096 \u1077 , \u1095 \u1077 \u1084  \u1074 \u1088 \u1077 \u1084 \u1103  "exp" \u1074  \u1090 \u1086 \u1082 \u1077 \u1085 \u1077  - \u1086 \u1085  \u1080 \u1089 \u1090 \u1077 \u1082 \
        return (Date.now() / 1000) < payload.exp;\
    \} catch (e) \{\
        return false;\
    \}\
\};\
\
window.syncAuthStatus = () => \{\
    const token = localStorage.getItem('access_token');\
    let isLoggedIn = localStorage.getItem('is_logged_in') === 'true';\
\
    // \uc0\u1046 \u1077 \u1089 \u1090 \u1082 \u1072 \u1103  \u1087 \u1088 \u1086 \u1074 \u1077 \u1088 \u1082 \u1072 : \u1077 \u1089 \u1083 \u1080  \u1102 \u1079 \u1077 \u1088  "\u1079 \u1072 \u1083 \u1086 \u1075 \u1080 \u1085 \u1077 \u1085 ", \u1085 \u1086  \u1090 \u1086 \u1082 \u1077 \u1085  \u1089 \u1090 \u1091 \u1093  - \u1074 \u1099 \u1082 \u1080 \u1076 \u1099 \u1074 \u1072 \u1077 \u1084  \u1077 \u1075 \u1086 \
    if (isLoggedIn && !window.isTokenValid(token)) \{\
        log("Token expired! Forcing local logout.");\
        localStorage.clear();\
        localStorage.setItem('is_logged_in', 'false');\
        isLoggedIn = false;\
    \}\
\
    log(`Syncing status... Target: $\{isLoggedIn\}`);\
\
    let attempts = 0;\
    const interval = setInterval(() => \{\
        attempts++;\
        if (typeof bubble_fn_auth_status === 'function') \{\
            bubble_fn_auth_status(isLoggedIn ? "true" : "false");\
            log(`Status synced to Bubble: $\{isLoggedIn\}`);\
            clearInterval(interval);\
        \} else if (attempts > 100) \{ \
            log("Error: Bubble function not ready.");\
            clearInterval(interval);\
        \}\
    \}, 50); \
\};\
\
window.apiLogin = async (email, password) => \{\
    log("Starting login...");\
    try \{\
        const response = await fetch('https://api.dictum.kz/auth/login', \{\
            method: 'POST',\
            headers: \{ 'Content-Type': 'application/x-www-form-urlencoded' \},\
            body: new URLSearchParams(\{ username: email, password: password \})\
        \});\
        \
        if (!response.ok) \{\
            const err = await response.json().catch(() => (\{detail: "Login failed"\}));\
            throw new Error(err.detail || "\uc0\u1053 \u1077 \u1074 \u1077 \u1088 \u1085 \u1099 \u1081  \u1083 \u1086 \u1075 \u1080 \u1085  \u1080 \u1083 \u1080  \u1087 \u1072 \u1088 \u1086 \u1083 \u1100 ");\
        \}\
        \
        const data = await response.json();\
        \
        localStorage.clear();\
        localStorage.setItem('is_logged_in', 'true');\
        localStorage.setItem('user_id', data.user_id);\
        if (data.access_token) localStorage.setItem('access_token', data.access_token);\
        \
        if (typeof bubble_fn_auth_status === 'function') bubble_fn_auth_status("true");\
        window.syncAuthStatus();\
        \
        log("Login success!");\
        return "success";\
    \} catch (err) \{\
        alert(err.message);\
        return "error";\
    \}\
\};\
\
window.apiRegister = async (email, password, fullName) => \{\
    log("Starting registration...");\
    try \{\
        const response = await fetch('https://api.dictum.kz/auth/register', \{\
            method: 'POST',\
            headers: \{ 'Content-Type': 'application/json' \},\
            body: JSON.stringify(\{ email: email.trim(), password: password, full_name: fullName.trim() \})\
        \});\
        \
        if (!response.ok) \{\
            const error = await response.json().catch(() => (\{detail: "Reg failed"\}));\
            throw new Error(error.detail || "\uc0\u1054 \u1096 \u1080 \u1073 \u1082 \u1072  \u1088 \u1077 \u1075 \u1080 \u1089 \u1090 \u1088 \u1072 \u1094 \u1080 \u1080 ");\
        \}\
        \
        const data = await response.json();\
        \
        localStorage.clear();\
        localStorage.setItem('is_logged_in', 'true');\
        localStorage.setItem('user_id', data.user_id);\
        if (data.access_token) localStorage.setItem('access_token', data.access_token);\
        \
        if (typeof bubble_fn_auth_status === 'function') bubble_fn_auth_status("true");\
        window.syncAuthStatus();\
        \
        log("Registration success!");\
        return "success";\
    \} catch (err) \{\
        alert(err.message);\
        return "error";\
    \}\
\};\
\
window.apiLogout = async () => \{\
    log("Logging out...");\
    try \{\
        const token = localStorage.getItem('access_token');\
        await fetch('https://api.dictum.kz/auth/logout', \{ \
            method: 'POST',\
            headers: token ? \{ 'Authorization': `Bearer $\{token\}` \} : \{\}\
        \});\
    \} catch(e) \{\}\
    \
    localStorage.clear();\
    localStorage.setItem('is_logged_in', 'false');\
    \
    if (typeof bubble_fn_auth_status === 'function') bubble_fn_auth_status("false");\
    window.syncAuthStatus();\
    \
    return "success";\
\};\
\
window.apiDeleteAccount = async () => \{\
    const confirmDelete = confirm("\uc0\u1042 \u1099  \u1091 \u1074 \u1077 \u1088 \u1077 \u1085 \u1099 , \u1095 \u1090 \u1086  \u1093 \u1086 \u1090 \u1080 \u1090 \u1077  \u1085 \u1072 \u1074 \u1089 \u1077 \u1075 \u1076 \u1072  \u1091 \u1076 \u1072 \u1083 \u1080 \u1090 \u1100  \u1089 \u1074 \u1086 \u1081  \u1072 \u1082 \u1082 \u1072 \u1091 \u1085 \u1090 ? \u1069 \u1090 \u1086  \u1076 \u1077 \u1081 \u1089 \u1090 \u1074 \u1080 \u1077  \u1085 \u1077 \u1086 \u1073 \u1088 \u1072 \u1090 \u1080 \u1084 \u1086 .");\
    if (!confirmDelete) return "cancelled";\
\
    log("Deleting account...");\
    try \{\
        const token = localStorage.getItem('access_token');\
        if (!token) throw new Error("\uc0\u1053 \u1077 \u1090  \u1076 \u1086 \u1089 \u1090 \u1091 \u1087 \u1072 ");\
\
        const response = await fetch('https://api.dictum.kz/auth/me', \{ \
            method: 'DELETE',\
            headers: \{ 'Authorization': `Bearer $\{token\}` \}\
        \});\
\
        if (!response.ok) throw new Error("\uc0\u1054 \u1096 \u1080 \u1073 \u1082 \u1072  \u1087 \u1088 \u1080  \u1091 \u1076 \u1072 \u1083 \u1077 \u1085 \u1080 \u1080  \u1072 \u1082 \u1082 \u1072 \u1091 \u1085 \u1090 \u1072 ");\
\
        localStorage.clear();\
        localStorage.setItem('is_logged_in', 'false');\
        if (typeof bubble_fn_auth_status === 'function') bubble_fn_auth_status("false");\
        window.syncAuthStatus();\
        \
        alert("\uc0\u1042 \u1072 \u1096  \u1072 \u1082 \u1082 \u1072 \u1091 \u1085 \u1090  \u1073 \u1099 \u1083  \u1091 \u1089 \u1087 \u1077 \u1096 \u1085 \u1086  \u1091 \u1076 \u1072 \u1083 \u1077 \u1085 .");\
        return "success";\
    \} catch(err) \{\
        alert(err.message);\
        return "error";\
    \}\
\};\
\
window.syncAuthStatus();\
</script>}