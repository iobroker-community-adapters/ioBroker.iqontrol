const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Exercise the real adapter's object creation methods with an in-memory object store.
function createAdapter() {
    class MockAdapter extends EventEmitter {
        constructor() {
            super();
            this.objects = new Map();
            this.log = { silly() {}, debug() {}, error() {} };
        }
        async getObjectAsync(id) {
            return this.objects.get(id) || null;
        }
        async setObjectNotExistsAsync(id, object) {
            if (!this.objects.has(id)) {
                this.objects.set(id, object);
            }
        }
        async setObjectAsync(id, object) {
            if (id.includes('.')) {
                const parent = id.slice(0, id.lastIndexOf('.'));
                assert.equal(this.objects.get(parent)?.type, 'channel', `Missing parent before creating ${id}`);
            }
            this.objects.set(id, object);
        }
    }
    const module = { parent: true };
    vm.runInNewContext(readFileSync(path.join(__dirname, '../main.js'), 'utf8'), {
        require(name) {
            assert.equal(name, '@iobroker/adapter-core');
            return { Adapter: MockAdapter };
        },
        module,
    });
    return module.exports();
}

describe('Parent channels', () => {
    it('creates info and Popup channels before their children', async () => {
        const adapter = createAdapter();
        await adapter.createInfoConnection();
        await adapter.createPopup();
        assert.equal(adapter.objects.get('info')?.type, 'channel');
        assert.equal(adapter.objects.get('Popup')?.type, 'channel');
        assert.equal(adapter.objects.get('info.connection')?.type, 'state');
        assert.equal(adapter.objects.get('Popup.Message')?.type, 'state');
    });

    it('does not replace existing customized channels', async () => {
        const adapter = createAdapter();
        const popup = { type: 'channel', common: { name: 'Custom popup name' }, native: { custom: true } };
        const info = { type: 'channel', common: { name: 'Custom info name' }, native: { custom: true } };
        adapter.objects.set('Popup', popup);
        adapter.objects.set('info', info);
        await adapter.createPopup();
        await adapter.createInfoConnection();
        assert.equal(adapter.objects.get('Popup'), popup);
        assert.equal(adapter.objects.get('info'), info);
    });
});
