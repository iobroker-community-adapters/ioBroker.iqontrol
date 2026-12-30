const path = require('node:path');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { tests } = require('@iobroker/testing');

const popupId = 'iqontrol.0.Popup';
const messageId = `${popupId}.Message`;
const infoId = 'iqontrol.0.info';
const unusedId = 'iqontrol.0.testUnusedObject';

async function startAndWaitForCleanup(harness) {
    // The adapter's unused-object cleanup is asynchronous. Wait for a known obsolete object
    // to disappear before checking that the required parents have survived cleanup.
    await harness.objects.setObjectAsync(unusedId, {
        type: 'state',
        common: { name: 'Unused test fixture', type: 'string', role: 'text', read: true, write: false },
        native: {},
    });
    await harness.states.setStateAsync(`${infoId}.connection`, { val: false, ack: true });
    await harness.startAdapterAndWait(true);
    const deadline = Date.now() + 10000;
    while ((await harness.objects.getObjectAsync(unusedId)) && Date.now() < deadline) {
        await delay(50);
    }
    assert.ok(!(await harness.objects.getObjectAsync(unusedId)), 'Unused-object cleanup did not finish');
}

// Run integration tests - See https://github.com/ioBroker/testing for a detailed explanation and further options
tests.integration(path.join(__dirname, '..'), {
    defineAdditionalTests({ suite }) {
        suite('New Popup and info parents', getHarness => {
            it('creates both channels on startup and retains them during cleanup', async function () {
                this.timeout(60000);
                const harness = getHarness();
                await startAndWaitForCleanup(harness);
                assert.equal((await harness.objects.getObjectAsync(popupId))?.type, 'channel');
                assert.equal((await harness.objects.getObjectAsync(infoId))?.type, 'channel');
                assert.equal((await harness.objects.getObjectAsync(messageId))?.type, 'state');
                assert.equal((await harness.objects.getObjectAsync(`${infoId}.connection`))?.type, 'state');
            });
        });
        suite('Existing Popup and info parents', getHarness => {
            it('restores a missing parent without losing data or replacing the existing channel', async function () {
                this.timeout(60000);
                const harness = getHarness();
                // Simulate an existing installation with a missing parent and a customized channel.
                await harness.objects.setObjectAsync(messageId, {
                    type: 'state',
                    common: { name: 'Message', type: 'string', role: 'text', read: true, write: true },
                    native: {},
                });
                assert.ok(!(await harness.objects.getObjectAsync(popupId)));
                await harness.objects.setObjectAsync(infoId, {
                    type: 'channel',
                    common: { name: 'Custom information name' },
                    native: { testPreserved: true },
                });
                await harness.states.setStateAsync(messageId, { val: 'Existing popup message', ack: true });
                await startAndWaitForCleanup(harness);
                assert.equal((await harness.objects.getObjectAsync(popupId))?.type, 'channel');
                assert.equal((await harness.objects.getObjectAsync(messageId))?.type, 'state');
                assert.equal((await harness.states.getStateAsync(messageId))?.val, 'Existing popup message');
                const preserved = await harness.objects.getObjectAsync(infoId);
                assert.equal(preserved?.type, 'channel');
                assert.equal(preserved.common.name, 'Custom information name');
                assert.deepEqual(preserved.native, { testPreserved: true });
            });
        });
    },
});
