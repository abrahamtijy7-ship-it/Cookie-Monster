# Cookie Guardian - Installation Guide

---

## Loading as Unpacked Extension (Chrome / Edge)

### Chrome
1. Open Chrome and navigate to `chrome://extensions/`
2. Enable **Developer mode** (toggle in the top-right corner)
3. Click **"Load unpacked"**
4. Browse to and select the `Cookie Tracker` folder (the one containing `manifest.json`)
5. The Cookie Guardian icon should appear in your toolbar
6. Pin it by clicking the **Extensions puzzle icon** → click the **pin** next to Cookie Guardian

### Microsoft Edge
1. Open Edge and navigate to `edge://extensions/`
2. Enable **Developer mode** (toggle in the bottom-left)
3. Click **"Load unpacked"**
4. Select the `Cookie Tracker` folder
5. Pin the extension from the toolbar Extensions menu

### Setting Keyboard Shortcuts
After loading, keyboard shortcuts may need manual assignment:
1. Go to `chrome://extensions/shortcuts` (or `edge://extensions/shortcuts`)
2. Find "Cookie Guardian"
3. Set **Alt+C** for "Open Cookie Guardian popup"
4. Set **Alt+Shift+D** for "Delete all cookies for current site"

---

## Packaging for Chrome Web Store

### Step 1: Prepare Files
Ensure all required files are present:
```
Cookie Tracker/
├── manifest.json
├── popup.html
├── popup.js
├── background.js
├── options.html
├── options.js
├── utils.js
├── styles.css
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

### Step 2: Create ZIP
1. Select **all files inside** the `Cookie Tracker` folder (not the folder itself)
2. Right-click → **Send to** → **Compressed (zipped) folder**
3. Name it `cookie-guardian-v1.0.0.zip`

### Step 3: Upload to Chrome Web Store
1. Go to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)
2. Pay the one-time $5 developer registration fee (if first time)
3. Click **"New Item"**
4. Upload the ZIP file
5. Fill in the store listing details (see `STORE_LISTING.md`)
6. Upload screenshots (1280×800 or 640×400)
7. Submit for review (typically 1-3 business days)

---

## Firefox Version Modifications

Firefox uses Manifest V2 with some differences. Create a `manifest-firefox.json`:

### Key Changes

| Feature | Chrome (MV3) | Firefox (MV2) |
|---------|-------------|----------------|
| `manifest_version` | `3` | `2` |
| Background script | `"service_worker": "background.js"` | `"scripts": ["background.js"]` |
| Action | `"action"` | `"browser_action"` |
| Host permissions | `"host_permissions"` | Inside `"permissions"` |
| CSP | Object format | String format |

### Firefox manifest.json changes:

```json
{
  "manifest_version": 2,
  "name": "Cookie Guardian - Privacy Protector",
  "version": "1.0.0",

  "permissions": [
    "cookies",
    "storage",
    "activeTab",
    "browsingData",
    "notifications",
    "tabs",
    "alarms",
    "contextMenus",
    "<all_urls>"
  ],

  "browser_action": {
    "default_popup": "popup.html",
    "default_icon": {
      "16": "icons/icon16.png",
      "48": "icons/icon48.png",
      "128": "icons/icon128.png"
    }
  },

  "background": {
    "scripts": ["background.js"]
  },

  "options_ui": {
    "page": "options.html",
    "open_in_tab": true
  }
}
```

### Code Changes for Firefox

1. **`background.js`**: Replace `chrome.action.` with `chrome.browserAction.` (or use the `browser` namespace)
2. **API namespace**: Firefox supports `browser.*` (Promise-based) alongside `chrome.*` (callback-based). The Chrome API calls used in this extension work in Firefox via the WebExtension polyfill.
3. **Optional**: Add the [webextension-polyfill](https://github.com/nicklasmoeller/webextension-polyfill) library for seamless cross-browser compatibility.

### Testing in Firefox
1. Open Firefox and navigate to `about:debugging#/runtime/this-firefox`
2. Click **"Load Temporary Add-on"**
3. Select the `manifest.json` file (use the Firefox version)
4. The extension will be loaded until Firefox is closed

### Publishing to Firefox Add-ons (AMO)
1. Go to [addons.mozilla.org/developers](https://addons.mozilla.org/developers/)
2. Create a developer account (free)
3. Submit the ZIP with the Firefox manifest
4. Review typically takes 1-5 business days

---

## Troubleshooting

| Issue | Solution |
|-------|----------|
| Extension icon missing | Ensure PNG icons exist at the correct paths in the `icons/` folder |
| Badge not updating | Check `chrome://extensions/` for errors in the service worker |
| Cookies not listing | Verify `host_permissions` includes `<all_urls>` in manifest |
| Context menu not showing | Reload the extension or restart the browser |
| Keyboard shortcuts not working | Manually set them at `chrome://extensions/shortcuts` |
| "Service worker registration failed" | Check for syntax errors in `background.js` |
