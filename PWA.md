# 📱 Progressive Web App (PWA) Setup

Guide for files and settings needed to turn this project into a PWA using `@ducanh2912/next-pwa`.

---

## 🛠️ Required Files
Make sure the following files are created in their correct locations:

| File             | Location         | Description                                    |
| :---             | :---             | :---                                           |
| `manifest.json`  | `public/`        | Defines app properties (name, icons, colors).  |
| `layout.tsx`     | `app/`           | Contains the necessary Viewport and Meta tags. |
| `offline.tsx`    | `app/`           | The offline page.                              |
| `next.config.ts` | Root             | Configures the PWA package for Next.js.        |
| `package.json`   | Root             | Adds the build script for PWA --webpack.       |
| `.gitignore`     | Root             | Excludes auto-generated Service Worker files.  |

---

## 🚀 Handling the Service Worker

> [!TIP]
> When using `@ducanh2912/next-pwa` (or any Workbox-based library), you **do not need** to create the `sw.js` file manually. It is generated automatically during the build process.

### When should you create a custom Service Worker?
You only need to write custom Service Worker code for advanced logic not provided by the library, such as:

*   **Web Push Notifications:** Logic for receiving and displaying alerts.
*   **Custom Event Listeners:** Listening for specific events not covered by default settings.

> [!IMPORTANT]
> Even in these cases, the library allows you to create a **"Worker Template"**. This lets you integrate your own code with the auto-generated code, so you don't have to start from scratch.

