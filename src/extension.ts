import St from 'gi://St';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

export interface ClipboardEntry {
    type: 'text' | 'image' | 'file';
    content: string;
    preview: string;
}

export default class ClipboardManagerExtension extends Extension {
    private _history: ClipboardEntry[] = [];
    private _maxHistory: number = 25;
    private _clipboard: St.Clipboard;
    private _clearButton: St.Button | null = null;
    private _ownerChangedId: number = 0;

    private _indicator: PanelMenu.Button | null = null;
    private _menu: PopupMenu.PopupMenu | null = null;
    private _settings: Gio.Settings | null = null;
    private _customScrollView: St.ScrollView | null = null;

    private _pollTimerId: number = 0;
    private _lastPolledText: string = '';
    private _keybindingAction: string = 'toggle-menu';

    private _historyFile: Gio.File | null = null;

    constructor(metadata: any) {
        super(metadata);
        this._clipboard = St.Clipboard.get_default();
    }

    enable() {
        // console.log('CLIPBOARD: enable() started');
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
        if (this._menu) {
            this._refreshMenu();
        }

        this._bindKeybinding();
        this._startClipboardWatcher();

        // console.log('CLIPBOARD: enable() finished');
    }

    disable() {
        // console.log('CLIPBOARD: disable() started');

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

        if (this._customScrollView) {
            this._customScrollView.destroy();
            this._customScrollView = null;
        }

        if (this._clearButton) {
            this._clearButton.destroy();
            this._clearButton = null;
        }

        if (this._ownerChangedId > 0) {
            global.display.get_selection().disconnect(this._ownerChangedId);
            this._ownerChangedId = 0;
        }

        this._history = [];
        this._menu = null;
        this._lastPolledText = '';
        this._historyFile = null; // НОВОЕ: очищаем ссылку

        // console.log('CLIPBOARD: disable() finished');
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
                    // Конвертируем старый формат (строки) в новый (объекты)
                    this._history = parsed.map((item: any) => {
                        if (typeof item === 'string') {
                            return {
                                type: 'text',
                                content: item,
                                preview: this._makePreview(item),
                            };
                        }
                        return item;
                    });
                }
            }
        } catch (e) {
            console.error('CLIPBOARD: Ошибка загрузки истории', e);
        }
    }

    private _makePreview(text: string): string {
        const shortText =
            text.length > 40 ? text.substring(0, 40) + '...' : text;
        return shortText.replace(/\n/g, ' ');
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
        const selection = global.display.get_selection();
        this._ownerChangedId = selection.connect(
            'owner-changed',
            (_sel: any, type: Meta.SelectionType, _source: any) => {
                if (type !== Meta.SelectionType.SELECTION_CLIPBOARD) return;

                GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
                    this._processClipboardContent();
                    return GLib.SOURCE_REMOVE;
                });
            },
        );
    }

    private _processClipboardContent() {
        // 1. Проверяем на картинки (сначала PNG для скриншотов, потом JPEG)
        this._clipboard.get_content(
            St.ClipboardType.CLIPBOARD,
            'image/png',
            (_c, pngBytes) => {
                if (pngBytes && pngBytes.get_size() > 0) {
                    this._handleImage(pngBytes, 'png');
                    return;
                }

                this._clipboard.get_content(
                    St.ClipboardType.CLIPBOARD,
                    'image/jpeg',
                    (_c, jpgBytes) => {
                        if (jpgBytes && jpgBytes.get_size() > 0) {
                            this._handleImage(jpgBytes, 'jpg');
                            return;
                        }

                        // 2. Проверяем текст и файлы
                        this._clipboard.get_text(
                            St.ClipboardType.CLIPBOARD,
                            (_c, text) => {
                                if (
                                    !text ||
                                    text.trim() === '' ||
                                    text === this._lastPolledText
                                )
                                    return;

                                // Если текст начинается с file:// — это файл (Nautilus копирует файлы так)
                                if (text.startsWith('file://')) {
                                    try {
                                        const uris = text.split('\n');
                                        const filePath = GLib.filename_from_uri(
                                            uris[0],
                                        )[0];
                                        const file =
                                            Gio.File.new_for_path(filePath);

                                        if (file.query_exists(null)) {
                                            this._addToHistory(
                                                filePath,
                                                'file',
                                            );
                                            this._lastPolledText = text; // Запоминаем, чтобы не дублировать
                                        }
                                    } catch (e) {
                                        console.error(
                                            'CLIPBOARD: Ошибка парсинга файла',
                                            e,
                                        );
                                    }
                                } else {
                                    // Обычный текст
                                    this._lastPolledText = text;
                                    this._addToHistory(text, 'text');
                                }
                            },
                        );
                    },
                );
            },
        );
    }

    private _handleImage(bytes: GLib.Bytes, ext: string) {
        const cacheDir = GLib.get_user_cache_dir();
        const imageDir = Gio.File.new_for_path(
            `${cacheDir}/clipboard-manager/images`,
        );

        if (!imageDir.query_exists(null))
            imageDir.make_directory_with_parents(null);

        const filename = `img_${Date.now()}.${ext}`;
        const file = imageDir.get_child(filename);

        // АСИНХРОННАЯ запись — предотвращает зависание интерфейса!
        file.replace_contents_bytes_async(
            bytes,
            null,
            false,
            Gio.FileCreateFlags.REPLACE_DESTINATION,
            null,
            (sourceFile, res) => {
                try {
                    sourceFile.replace_contents_finish(res);
                    this._addToHistory(sourceFile.get_path()!, 'image');
                } catch (e) {
                    console.error('CLIPBOARD: Ошибка сохранения картинки', e);
                }
            },
        );
    }

    private _addToHistory(content: string, type: 'text' | 'image' | 'file') {
        if (type === 'text' && content.trim() === '') return;

        // Для изображений content — это путь к файлу. Проверяем дубликаты по пути.
        const index = this._history.findIndex(
            (item) => item.content === content,
        );
        if (index !== -1) this._history.splice(index, 1);

        let preview = content;
        if (type === 'text') {
            preview = this._makePreview(content);
        } else if (type === 'image') {
            preview = 'Изображение'; // Или можно оставить пустым
        }

        this._history.unshift({type, content, preview});
        if (this._history.length > this._maxHistory) this._history.pop();
        this._refreshMenu();
        this._saveHistory();
    }

    private _refreshMenu() {
        if (!this._menu) return;

        if (this._customScrollView) {
            try {
                this._customScrollView.destroy();
            } catch (e) {}
            this._customScrollView = null;
        }
        if (this._clearButton) {
            try {
                this._clearButton.destroy();
            } catch (e) {}
            this._clearButton = null;
        }
        this._menu.removeAll();

        if (this._history.length === 0) {
            this._menu.addMenuItem(
                new PopupMenu.PopupMenuItem('История пуста', {reactive: false}),
            );
            return;
        }

        this._customScrollView = new St.ScrollView({
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            style: 'max-height: 250px;',
            x_expand: true,
        });

        const box = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        this._customScrollView.add_child(box);

        this._history.forEach((entry, index) => {
            const itemBox = new St.BoxLayout({
                x_expand: true,
                style_class: 'popup-menu-item',
            });
            let selectBtn: St.Button;

            if (entry.type === 'image') {
                const gicon = new Gio.FileIcon({
                    file: Gio.File.new_for_path(entry.content),
                });
                selectBtn = new St.Button({
                    child: new St.Icon({gicon: gicon, icon_size: 32}),
                    x_expand: true,
                    style_class: 'popup-menu-item',
                });
            } else if (entry.type === 'file') {
                const file = Gio.File.new_for_path(entry.content);
                let icon: St.Icon;

                // ВАЖНО: Оборачиваем в try/catch, чтобы битый файл не ломал меню
                try {
                    const info = file.query_info(
                        'standard::icon',
                        Gio.FileQueryInfoFlags.NONE,
                        null,
                    );
                    icon = new St.Icon({gicon: info.get_icon(), icon_size: 24});
                } catch (e) {
                    // Если файла нет или нет прав, ставим дефолтную иконку
                    icon = new St.Icon({
                        icon_name: 'text-x-generic-symbolic',
                        icon_size: 24,
                    });
                }

                const fileBox = new St.BoxLayout({
                    x_expand: true,
                    style_class: 'popup-menu-item',
                });
                fileBox.add_child(icon);

                const label = new St.Label({
                    text: file.get_basename() || 'Файл',
                    x_expand: true,
                    y_align: Clutter.ActorAlign.CENTER,
                });
                fileBox.add_child(label);

                selectBtn = new St.Button({
                    child: fileBox,
                    x_expand: true,
                    style_class: 'popup-menu-item',
                });
            } else {
                selectBtn = new St.Button({
                    label: entry.preview,
                    x_expand: true,
                    style_class: 'popup-menu-item',
                });
            }

            // На всякий случай проверяем, что кнопка создалась
            if (!selectBtn) return;

            selectBtn.connect('clicked', () => {
                try {
                    if (entry.type === 'text') {
                        this._clipboard.set_text(
                            St.ClipboardType.CLIPBOARD,
                            entry.content,
                        );
                        this._lastPolledText = entry.content;
                    } else if (entry.type === 'image') {
                        const [success, bytes] = Gio.File.new_for_path(
                            entry.content,
                        ).load_contents(null);
                        if (success)
                            this._clipboard.set_content(
                                St.ClipboardType.CLIPBOARD,
                                'image/jpeg',
                                bytes,
                            );
                    } else if (entry.type === 'file') {
                        // Для файлов копируем URI
                        const uri = Gio.File.new_for_path(
                            entry.content,
                        ).get_uri();
                        this._clipboard.set_text(
                            St.ClipboardType.CLIPBOARD,
                            uri,
                        );
                        this._lastPolledText = uri;
                    }
                } catch (e) {
                    console.error('CLIPBOARD: Ошибка вставки', e);
                }
                if (this._menu) this._menu.close({animate: false});
            });

            const deleteBtn = new St.Button({
                child: new St.Icon({
                    icon_name: 'window-close-symbolic',
                    style_class: 'popup-menu-icon',
                }),
                style_class: 'icon-button',
                y_align: Clutter.ActorAlign.CENTER,
            });

            deleteBtn.connect('clicked', () => {
                this._history.splice(index, 1);
                this._saveHistory();
                this._refreshMenu();
            });

            itemBox.add_child(selectBtn);
            itemBox.add_child(deleteBtn);
            box.add_child(itemBox);
        });

        if (this._customScrollView) {
            (this._menu as any).box.add_child(this._customScrollView);
        }

        this._menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._clearButton = new St.Button({
            label: 'Очистить всё',
            style_class: 'popup-menu-item',
            x_expand: true,
            style: 'color: #ff5555;',
        });

        this._clearButton.connect('clicked', () => {
            this._history = [];
            this._saveHistory();
            this._refreshMenu();
            if (this._menu) this._menu.close({animate: false});
        });

        if (this._clearButton) {
            (this._menu as any).box.add_child(this._clearButton);
        }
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
