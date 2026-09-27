async function decrypt(token, secret) {
    const encoder = new TextEncoder();

    // 1. Derive the 32-byte key: SHA-256(secret)
    const keyHash = await crypto.subtle.digest("SHA-256", encoder.encode(secret));

    // 2. Fernet uses the SECOND 16 bytes (16-31) for AES-128-CBC
    const aesKey = await crypto.subtle.importKey(
        "raw",
        keyHash.slice(16, 32), 
        { name: "AES-CBC" },
        false,
        ["decrypt"]
    );

    // 3. Decode URL-safe base64 token
    const base64 = token.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));

    // 4. Extract IV (16B starting at index 9) and Ciphertext (ends 32B before HMAC)
    const iv = bytes.subarray(9, 25);
    const ciphertext = bytes.subarray(25, bytes.length - 32);

    // 5. Decrypt and parse JSON
    const decryptedBuffer = await crypto.subtle.decrypt(
        { name: "AES-CBC", iv },
        aesKey,
        ciphertext
    );

    return JSON.parse(new TextDecoder().decode(decryptedBuffer));
}

function getStorageKey() {
    for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith('septim-canteen')) {
            return key;
        }
    }
    return null;
}

function isLoggedIn() {
    const key = getStorageKey();
    if (!key) return false;

    try {
        const dataStr = window.localStorage.getItem(key);
        if (!dataStr) return false;
        
        const data = JSON.parse(dataStr);
        return data?.userSystemInfo?.auth !== null;
    } catch (e) {
        console.error("Chyba při čtení localStorage:", e);
        return false;
    }
}

async function getSession() {
	// Check settings and the master toggle switch
	const { url, secret, encrypt, enabled } = await chrome.storage.local.get(['url', 'secret', 'encrypt', 'enabled']);
	if (!enabled || !url || !secret) return null;
	
	try {
		// Fetch session data from the server
		const res = await fetch(url, {
			headers: {'Authorization': `Bearer ${secret}` }
		});
		if (!res.ok) {
			console.error("Fetch response error.", res.status, res.statusText);
			return null;
		}

		// Successful fetch
		if (encrypt) {
			console.log("Using decryption.")
			return await decrypt(await res.text(), encrypt);
		}
		
		return await res.json();
	} catch (err) {
		console.error("Fetch failed. (CORS? Incorrect/missing url or secret? Server down?)", err);
		return null;
	}
}

(async function () {
	// Infinite loop prevension; TODO: set the lock when getSession fails, currently dead code
	if (window.sessionStorage.getItem('ext_auth_lock')) {
        window.sessionStorage.removeItem('ext_auth_lock');
        console.warn("Canteen autologin failed, loading normally.");
        return; 
    }

	if (isLoggedIn()) {
		console.log("Already logged in.");
		return;
	}
	
	// Not logged in, stop loading and obtain session data
	window.stop();
	const sessionData = await getSession();

	// Put obtained data into localStorage
	for (const [key, value] of Object.entries(sessionData.canteen)) {
		console.log("Loaded septim authentization to key", key);
        window.localStorage.setItem(key, value);
    }

	window.location.reload();
})();
