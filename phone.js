/* What only the Android app can do. In a browser window.Phone is null and the
   app falls back to downloads and the calendar file. */
(function () {
  'use strict';
  const cap = window.Capacitor;
  if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) { window.Phone = null; return; }
  const { LocalNotifications, Filesystem, Share, SharedText } = cap.Plugins;
  const SLOTS = 30;   // one notification per day, planned this far ahead
  const CHANNEL = { id: 'reminder', name: 'Daily reminder', description: 'One of your words, once a day', importance: 4, vibration: true };

  window.Phone = {
    SLOTS,
    async allowed() {
      let p = await LocalNotifications.checkPermissions({});
      if (p.display !== 'granted') p = await LocalNotifications.requestPermissions({});
      return p.display === 'granted';
    },
    // Replaces whatever was planned before. An empty list turns reminders off.
    async plan(list) {
      await LocalNotifications.cancel({ notifications: Array.from({ length: SLOTS }, (x, i) => ({ id: i + 1 })) });
      if (!list.length) return;
      await LocalNotifications.createChannel(CHANNEL);
      // On time needs an exact alarm: Android may hold any other kind for an hour, and opening
      // the app in that hour planned the day away. Asking for one without leave opens a settings page.
      const exact = (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted';
      await LocalNotifications.schedule({ notifications: list.map((n, i) => ({
        id: i + 1, title: n.title, body: n.body, channelId: CHANNEL.id, extra: { word: n.id || '' },
        schedule: { at: n.at, allowWhileIdle: true }, isExactNotification: exact
      })) });
    },
    // Passes on the id of the word the reminder was about.
    onReminderTap(fn) { LocalNotifications.addListener('localNotificationActionPerformed', e => fn(((e.notification || {}).extra || {}).word)); },
    async sendFile(name, text) {
      const file = await Filesystem.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
      await Share.share({ title: name, files: [file.uri] });
    },
    async sendPicture(name, blob) {
      const data = await new Promise((ok, no) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no;
        r.readAsDataURL(blob);
      });
      const file = await Filesystem.writeFile({ path: name, data, directory: 'CACHE' });
      await Share.share({ files: [file.uri] });
    },
    // Text picked or shared in another app, now or while this app was closed.
    onShared(fn) {
      const take = async () => {
        const s = await SharedText.take({});
        if (s && (s.text || s.title)) fn(s);
      };
      SharedText.addListener('shared', take);
      take();
    }
  };
})();
