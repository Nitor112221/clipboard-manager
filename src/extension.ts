import St from 'gi://St';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

export default class ClipboardManagerExtension extends Extension {
    private _history: string[] = [];
    private _maxHistory: number = 25;
    private _clipboard: St.Clipboard;

    private _indicator: PanelMenu.Button | null = null;
    private _menu: PopupMenu.PopupMenu | null = null;
    private _settings: Gio.Settings | null = null;

    private _pollTimerId: number = 0;
    private _lastPolledText: string = '';
    private _keybindingAction: string = 'toggle-menu';

    private _historyFile: Gio.File | null = null;

    constructor(metadata: any) {
        super(metadata);
        this._clipboard = St.Clipboard.get_default();
    }

    enable() {
        console.log('CLIPBOARD: enable() started');
        this._settings = this.getSettings();

        this._maxHistory = this._settings.get_int('history-limit');

        this._settings.connect('changed::history-limit', () => {
            if (!this._settings) return;
            this._maxHistory = this._settings.get_int('history-limit');
            if (this._history.length > this._maxHistory) {
                this._history = this._history.slice(0, this._maxHistory);
                this._refreshMenu();
                this._saveHistory();
            }
        });

        this._initHistoryFile();
        this._loadHistory();

        this._indicator = new PanelMenu.Button(0.0, this.metadata.name, false);
        this._indicator.add_child(
            new St.Icon({
                icon_name: 'edit-paste-symbolic',
                style_class: 'system-status-icon',
            }),
        );
        Main.panel.addToStatusArea(this.metadata.uuid, this._indicator);

        this._menu = this._indicator.menu;
        this._refreshMenu();

        this._bindKeybinding();
        this._startClipboardWatcher();

        console.log('CLIPBOARD: enable() finished');
    }

    disable() {
        console.log('CLIPBOARD: disable() started');

        if (this._pollTimerId > 0) {
            GLib.source_remove(this._pollTimerId);
            this._pollTimerId = 0;
        }

        if (this._settings) {
            Main.wm.removeKeybinding(this._keybindingAction);
            this._settings = null;
        }

        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }

        this._history = [];
        this._menu = null;
        this._lastPolledText = '';
        this._historyFile = null; // НОВОЕ: очищаем ссылку

        console.log('CLIPBOARD: disable() finished');
    }

    private _initHistoryFile() {
        const cacheDir = GLib.get_user_cache_dir();
        const dir = Gio.File.new_for_path(`${cacheDir}/clipboard-manager`);

        // Создаем директорию, если её нет
        if (!dir.query_exists(null)) {
            dir.make_directory_with_parents(null);
        }

        this._historyFile = dir.get_child('history.json');
    }

    private _loadHistory() {
        if (!this._historyFile || !this._historyFile.query_exists(null)) return;

        try {
            const [success, contents] = this._historyFile.load_contents(null);
            if (success) {
                const textDecoder = new TextDecoder();
                const jsonString = textDecoder.decode(contents);
                const parsed = JSON.parse(jsonString);
                if (Array.isArray(parsed)) {
                    this._history = parsed;
                }
            }
        } catch (e) {
            console.error('CLIPBOARD: Ошибка загрузки истории', e);
        }
    }

    private _saveHistory() {
        if (!this._historyFile) return;

        try {
            const textEncoder = new TextEncoder();
            const contents = textEncoder.encode(JSON.stringify(this._history));
            this._historyFile.replace_contents(
                contents,
                null,
                false,
                Gio.FileCreateFlags.REPLACE_DESTINATION,
                null,
            );
        } catch (e) {
            console.error('CLIPBOARD: Ошибка сохранения истории', e);
        }
    }

    private _startClipboardWatcher() {
        this._pollTimerId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            1000,
            () => {
                this._clipboard.get_text(
                    St.ClipboardType.CLIPBOARD,
                    (_clipboard, text) => {
                        if (text && text !== this._lastPolledText) {
                            this._lastPolledText = text;
                            this._addToHistory(text);
                        }
                    },
                );
                return GLib.SOURCE_CONTINUE;
            },
        );
    }

    private _addToHistory(text: string) {
        if (text.trim() === '') return;

        const index = this._history.indexOf(text);
        if (index !== -1) {
            this._history.splice(index, 1);
        }

        this._history.unshift(text);

        if (this._history.length > this._maxHistory) {
            this._history.pop();
        }

        this._refreshMenu();
        this._saveHistory();
    }

    private _refreshMenu() {
        if (!this._menu) return;
        this._menu.removeAll();

        if (this._history.length === 0) {
            this._menu.addMenuItem(
                new PopupMenu.PopupMenuItem('История пуста', {reactive: false}),
            );
            return;
        }

        this._history.forEach((text) => {
            const shortText =
                text.length > 40 ? text.substring(0, 40) + '...' : text;
            const displayText = shortText.replace(/\n/g, ' ');

            const item = new PopupMenu.PopupMenuItem(displayText);
            item.connect('activate', () => {
                this._clipboard.set_text(St.ClipboardType.CLIPBOARD, text);
                if (this._menu) this._menu.close({animate: false});
            });
            this._menu.addMenuItem(item);
        });
    }

    private _bindKeybinding() {
        if (!this._settings) return;

        Main.wm.addKeybinding(
            this._keybindingAction,
            this._settings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
            () => {
                if (this._menu) this._menu.toggle();
            },
        );
    }
}
