import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {
    ExtensionPreferences,
    gettext as _,
} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class ClipboardManagerPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window: Adw.PreferencesWindow) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage();
        window.add(page);

        const group = new Adw.PreferencesGroup({
            title: _('Настройки буфера обмена'),
            description: _('Настройте поведение менеджера буфера обмена'),
        });
        page.add(group);

        const limitRow = new Adw.SpinRow({
            title: _('Лимит истории'),
            subtitle: _('Максимальное количество сохраняемых записей'),
            adjustment: new Gtk.Adjustment({
                lower: 5,
                upper: 500,
                step_increment: 5,
            }),
        });

        settings.bind(
            'history-limit',
            limitRow,
            'value',
            Gio.SettingsBindFlags.DEFAULT,
        );
        group.add(limitRow);
    }
}
