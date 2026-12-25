import { expect, type BrowserContext } from '@playwright/test';

export type Alert = {title: string; body: string; tag: string};
type Entry = {name: string; at: number; status?: string; alert?: Alert};

/**
 * Follows the browser's own push and notification log (DevTools, Background services).
 *
 * Do not poll getNotifications() to detect an alert. In Chromium, a call that overlaps the
 * display removes that alert from the list for good, although it is on screen. Alerts without
 * a system notification centre also close by themselves after about 25 seconds.
 */
export async function watchAlerts(context: BrowserContext, origin: string) {
  const page = await context.newPage(); // Blank. Keep it open, closing it ends the log.
  const session = await context.newCDPSession(page);
  const log: Entry[] = [];
  session.on('BackgroundService.backgroundServiceEventReceived', ({backgroundServiceEvent: event}) => {
    if (new URL(event.origin).origin !== origin) return;
    const value = (key: string) => event.eventMetadata.find(item => item.key === key)?.value ?? '';
    // Push entries also hold the decrypted payload. Copy only the fields named here.
    log.push({
      name: event.eventName,
      at: event.timestamp * 1000,
      ...(event.eventName === 'Push event completed' && {status: value('Status')}),
      ...(event.eventName === 'Notification displayed' &&
        {alert: {title: value('Title'), body: value('Body'), tag: event.instanceId}}),
    });
  });
  for (const service of ['pushMessaging', 'notifications'] as const) {
    await session.send('BackgroundService.setRecording', {service, shouldRecord: true});
    await session.send('BackgroundService.startObserving', {service});
  }

  const displayed = () => log.flatMap(entry => entry.alert ?? []);

  // Reads through the worker so that no app page has to be open.
  async function listed() {
    const worker = context.serviceWorkers().find(item => new URL(item.url()).pathname === '/sw.js');
    if (!worker) throw new Error('The app worker is not available.');
    return worker.evaluate(async () => {
      const {registration} = globalThis as unknown as {registration: ServiceWorkerRegistration};
      const binding = await (await caches.match('/__sbh-reminder-binding'))?.json();
      return (await registration.getNotifications()).map(alert => ({
        title: alert.title, body: alert.body, tag: alert.tag, ownDevice: alert.data?.device === binding?.id,
        savedIcon: !!alert.icon?.startsWith('data:image/png'),
      }));
    });
  }

  /** Requires one real push, shown once with this exact text, bound to this device, without an icon download. */
  async function expectAlert(alert: Alert, timeout: number) {
    try {
      await expect.poll(displayed, {timeout, intervals: [250],
        message: 'Alerts displayed by the browser'}).toEqual([alert]);
    } catch (error) {
      console.log('Browser events', log.map(entry =>
        [new Date(entry.at).toISOString(), entry.name, entry.status].filter(Boolean).join(' ')));
      throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
    expect(await listed()).toEqual([{...alert, ownDevice: true, savedIcon: true}]);
    expect(displayed()).toEqual([alert]);
    const steps = ['Push message received', 'Push event dispatched', 'Notification displayed', 'Push event completed'];
    expect(log.filter(entry => steps.includes(entry.name)).map(entry => entry.name)).toEqual(steps);
    expect(log.find(entry => entry.name === 'Push event completed')?.status).toBe('Success');
    const time = (name: string) => new Date(log.find(entry => entry.name === name)!.at).toISOString();
    return `received ${time(steps[0])}, displayed ${time(steps[2])}`;
  }

  return {page, log, displayed, expectAlert};
}
