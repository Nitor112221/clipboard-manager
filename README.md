# Clipboard Manager for GNOME

A simple, fast, and secure clipboard history manager for GNOME Shell, inspired by the Windows 10/11 (`Win+V`) clipboard.

## Features
* **Clipboard History:** Saves your recently copied items.
* **Multiple Formats:** Supports Text, Images (PNG/JPEG), and Files.
* **Persistent:** History survives system reboots.
* **Customizable:** Change history limit and hotkeys in settings.

## Installation

### Requirements
* GNOME Shell 45 or newer (Wayland or X11).
* `glib2` (usually pre-installed).
* `wl-clipboard` (optional, for better Wayland support).

### Method 1: From GitHub Release (Recommended)
1. Go to the [Releases page](https://github.com/Nitor112221/clipboard-manager/releases).
2. Download the latest `clipboard-manager.zip` file.
3. Install it via terminal:
   ```bash
   gnome-extensions install clipboard-manager.zip
   ```
4. Restart GNOME Shell (Log out and log back in).
5. Enable the extension:
   ```bash
   gnome-extensions enable clipboard-manager@Nitor112221.github.io
   ```

### Method 2: Build from Source (For Developers)
1. Clone the repository:
   ```bash
   git clone https://github.com/Nitor112221/clipboard-manager.git
   cd clipboard-manager
   ```
2. Install dependencies and build:
   ```bash
   npm install
   npm run build:install
   ```
3. Restart GNOME Shell and enable the extension.

## Usage
* Press `Super+V` (or your custom hotkey) to open the clipboard menu.
* Click on any item to copy it back to the clipboard.
* Use the `X` button to delete a specific item, or "Clear All" to wipe the history.

##  Built With
* TypeScript & GJS
* GNOME Shell Extensions API
* `esbuild`

## License
This project is licensed under the GPL-3.0 License - see the [LICENSE](LICENSE) file for details.
