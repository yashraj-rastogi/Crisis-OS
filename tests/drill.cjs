const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

async function post(url, data, method = 'POST') {
  const result = await fetch(url, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: JSON.stringify(data) });
  const json = await result.json();
  assert.ok(result.ok, JSON.stringify(json));
  return json;
}

async function seed(path, data) {
  const fields = Object.fromEntries(Object.entries(data).map(([key, value]) =>
    [key, typeof value === 'object' ? value : typeof value === 'boolean' ? { booleanValue: value } : { stringValue: value }]));
  await post('http://127.0.0.1:8080/v1/projects/demo-crisis/databases/(default)/documents/' + path, { fields }, 'PATCH');
}

async function drill() {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
  process.env.VITE_USE_EMULATORS = 'true';
  const { createServer } = await import('vite');
  const server = await createServer({ server: { host: '127.0.0.1', port: 5173, strictPort: true } });
  await server.listen();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true }).catch(async err => { await server.close(); throw err; });
  const origin = 'http://127.0.0.1:5173';
  const pages = [];
  async function capture(tab, name, focus) {
    if (!process.env.DRILL_CAPTURE) return;
    if (focus) await tab.getByText(focus).first().evaluate(el => el.scrollIntoView({ block: 'center' }));
    await tab.waitForTimeout(450);
    await tab.screenshot({ path: process.env.DRILL_CAPTURE + '/' + name + '.png', animations: 'disabled' });
  }
  async function page() {
    const tab = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    pages.push(tab);
    tab.setDefaultTimeout(12000);
    tab.on('pageerror', error => console.error(error.message));
    await tab.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
    return tab;
  }
  const scope = { orgId: 'training', propertyId: 'lodge' };
  async function signIn(role, path) {
    const email = role + randomUUID() + '@example.test', password = randomUUID();
    const { localId: uid } = await post('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-only',
      { email, password, returnSecureToken: true });
    await seed('users/' + uid, { ...scope, uid, role, email, displayName: role });
    const tab = await page();
    await tab.goto(origin + path);
    await tab.locator('input[type=email]').fill(email);
    await tab.locator('input[type=password]').fill(password);
    await tab.getByRole('button', { name: 'Sign In', exact: true }).click();
    await tab.waitForURL(origin + path);
    return tab;
  }
  try {
    const demo = await page();
    await require('./public-demo.cjs')(demo, origin);
    await demo.close();
    pages.pop();
    await seed('properties/lodge', { orgId: scope.orgId, name: 'Training Lodge', isActive: true, joinCode: 'ABC234' });
    await seed('guestAccess/ABC234', scope);
    await seed('incidents/drill', { ...scope, type: 'fire', location: { mapValue: { fields: { freeText: { stringValue: 'Drill hall' } } } }, aiOutput: { mapValue: { fields: {
      staffChecklist: { arrayValue: { values: Array.from({length:5}, (_,i) => ({stringValue:'Drill task ' + i})) } },
      guestInstructions: { mapValue: { fields: { en: {stringValue:'Draft'} } } },
    } } }, state: 'draft', details: 'Training only', createdBy: 'trainer', createdByRole: 'staff' });
    const guest = await page();
    await guest.goto(origin + '/guest/join?code=ABC234');
    await guest.getByPlaceholder('John Doe').fill('Sam Drill');
    await guest.getByPlaceholder('e.g. 204').fill('204');
    await capture(guest, '01');
    await guest.getByText('Join Safety Channel').click();
    await guest.waitForURL('**/guest/home');
    await guest.reload();
    await guest.getByText('No active alerts', {exact:true}).waitFor();
    console.log('Guest joined and reloaded');
    const manager = await signIn('manager','/manager/incidents/drill/broadcast');
    await manager.getByText('Edit message',{exact:true}).click();
    const message = 'Training drill only. Test check-in.';
    await manager.locator('textarea').first().fill(message);
    await manager.getByText('Publish property alert').click();
    await guest.getByText(message).waitFor();
    const staff = await Promise.all([1,2].map(() => signIn('staff','/staff/incidents/drill/checklist')));
    await Promise.all(staff.map(tab => tab.getByText('0 of 5 tasks complete').waitFor()));
    await staff[0].getByText('Drill task 0').click();
    await staff[1].getByText('1 of 5 tasks complete').waitFor();
    await Promise.all(staff.map(tab => tab.reload()));
    await Promise.all(staff.map(tab => tab.getByText('1 of 5 tasks complete').waitFor()));
    await staff[1].goto(origin + '/staff/incidents/drill/update');
    await staff[1].locator('textarea').fill('Draft staff update');
    await capture(guest, '02');
    await guest.getByText(message).click();
    await guest.getByText("I'm Safe", {exact:true}).click();
    await guest.getByRole('heading', { name: 'Status recorded by the server' }).waitFor();
    await guest.getByLabel('Current location (optional)').fill('Training lobby');
    await guest.context().setOffline(true);
    await guest.getByText('I Need Help', {exact:true}).click();
    await guest.getByRole('heading', { name: /Delivery pending/ }).waitFor();
    await capture(guest, '03');
    await guest.context().setOffline(false);
    await guest.getByRole('heading', { name: 'Status recorded by the server' }).waitFor();
    await manager.getByText('Sam Drill', {exact:true}).first().waitFor();
    await capture(guest, '04');
    await capture(manager, '05', 'Acknowledge request');
    await manager.getByText('Acknowledge request').click();
    await guest.getByText(/A manager acknowledged your request/).waitFor();
    await capture(guest, '06');
    console.log('Offline check-in replayed and manager acknowledgement confirmed');
    await manager.goto(origin + '/manager/incidents/drill/handoff');
    await manager.getByText('Generate Handoff Link').click();
    await manager.getByText('Copy Link').waitFor();
    const responder = await signIn('responder', '/responder/incidents/drill/view');
    await responder.getByText('(Sam Drill)').waitFor();
    assert.match(await responder.locator('body').innerText(), /204/);
    await responder.getByText(/Training lobby/).first().waitFor();
    await capture(responder, '07', '(Sam Drill)');
    await manager.goto(origin + '/manager/incidents/drill/live');
    await manager.getByText('Resolve Incident',{exact:true}).click();
    await manager.getByLabel(/Resolution reason/).fill('Drill complete');
    await manager.getByText('Confirm resolution').click();
    await guest.getByText(/Check-ins are closed/).waitFor();
    await capture(guest, '08');
    await responder.getByText('Access Denied').waitFor({timeout: 2000});
    assert.equal(await responder.getByText('(Sam Drill)').count(), 0);
    assert.ok(await staff[0].getByRole('button',{name:'Drill task 0'}).isDisabled());
    assert.ok(await staff[1].getByRole('button',{name:'Submit Update'}).isDisabled());
    await responder.reload();
    await responder.getByText('Access Denied').waitFor();
    await capture(responder, '09');
    console.log('Room verified, incident closed and responder access ended');
  } catch (err) {
    for (const tab of pages) console.error(tab.url(), (await tab.locator('body').innerText()).slice(0,420));
    throw err;
  } finally {
    await browser.close();
    await server.close();
  }
}
drill().catch(error => { console.error(error); process.exitCode = 1; });
