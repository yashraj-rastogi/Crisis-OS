const assert = require('node:assert/strict');

module.exports = async function checkPublicDemo(tab, origin) {
  const requests = [];
  tab.on('request', request => {
    if (['xhr', 'fetch'].includes(request.resourceType())) requests.push(request.url());
  });
  await tab.goto(origin + '/login');
  const click = name => tab.getByRole('button', { name, exact: true }).click();
  const see = text => tab.getByText(text, { exact: true }).first().waitFor();
  const signIn = async (name, password) => {
    await tab.locator('input[type=email]').fill(name.toLowerCase() + '@crisis.example');
    await tab.locator('input[type=password]').fill(password);
    await click('Sign In');
  };
  await see('Try a demo account');
  requests.length = 0;
  await signIn('Admin', 'wrong');
  await see('Use the shared password shown with the demo accounts.');
  for (const role of ['Admin','Manager','Guest','Staff','Responder']) {
    await signIn(role, 'TryCrisis42');
    await see(role + ' dashboard');
    await click('Exit demo');
  }
  await tab.getByRole('button', { name: /Manager manager@crisis.example/i }).click();
  await click('Acknowledge request');
  await click('Guest');
  await see('Room 204 · I Need Help · Acknowledged');
  await click("I'm Safe");
  await click('Staff');
  await tab.getByLabel('Review the guest list').check();
  await click('Manager');
  await see('Staff tasks completed · 1 of 3');
  await click('Resolve drill');
  await click('Responder');
  await see('Drill closed. Switch to Admin to start another.');
  await click('Exit demo');
  await tab.getByRole('button', { name: /Guest guest@crisis.example/i }).click();
  await see('Room 204 · I Need Help');
  assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(requests.filter(url => !url.startsWith(origin + '/')), []);
  console.log('Five demo logins, role switching, isolation and reset passed');
};
