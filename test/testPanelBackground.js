const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Run the admin save handler without booting the rest of the browser UI.
const source = fs.readFileSync(path.join(__dirname, '../admin/index_m.js'), 'utf8');
const [handler] = source.match(/^async function save\(callback\)[\s\S]*?^}/m);
const clock = './images/widgets/clock/clock_analog.html';

function createForm(instance = 0, views = []) {
    const originalViews = JSON.parse(JSON.stringify(views));
    let fields;
    const downloads = [];
    function $(selector) {
        if (selector === '.value') return { each: fn => Object.keys(fields).forEach(id => fn.call({ id })) };
        if (selector === '<meta name="widget-datapoint">') {
            return { filter: () => ({ each: fn => fn.call({ content: 'default|{key}' }) }) };
        }
        if (typeof selector === 'string') return { val: () => fields[selector.slice(1)] };
        return {
            val: () => fields[selector.id],
            attr: key => selector[key],
            prop: key => selector[key],
            data: () => ({}),
        };
    }
    const context = {
        $,
        views,
        toolbar: [],
        lists: [],
        version: 1,
        instance,
        udef: 'undefined',
        optionsLayoutDefaultIcons: {},
        optionsLayoutDefaultSymbols: {},
        updateSymbolicLinks() {},
        socket: { emit() {} },
        removeDuplicates: items => items,
        imagePath: 'builtin',
        userfilesImagePath: 'user',
        async downloadFileAsStringAsync(filename, folder) {
            downloads.push([filename, folder]);
            return '<meta name="widget-datapoint">';
        },
    };
    // The host page already owns this global constant.
    const save = vm.runInNewContext(`const query = {};\n${handler}\nsave`, context);
    return async (value, role = 'const') => {
        fields = value === undefined ? {} : { panelBackgroundURLCommonRole: role, panelBackgroundURLValue: value };
        const saved = [];
        downloads.length = 0;
        await save(obj => saved.push(obj));
        assert.equal(saved.length, 1);
        assert.equal(saved[0].panelBackgroundURLValue, value);
        assert.equal(saved[0].panelBackgroundURLCommonRole, fields.panelBackgroundURLCommonRole);
        assert.deepEqual(saved[0].views, originalViews);
        return { downloads: downloads.slice(), ids: Array.from(saved[0].widgetsDatapoints, point => point.id) };
    };
}

it('clears widget parameters on repeated saves across two forms', async () => {
    const saveForm = createForm();
    const other = createForm(1);
    assert.deepEqual((await saveForm(`${clock}?key=first`)).ids, ['first']);
    assert.deepEqual((await other(`${clock}?key=second`)).ids, ['second']);
    assert.deepEqual((await saveForm('./../iqontrol.meta/userimages/userwidgets/custom.html?key=new')).ids, ['new']);
    assert.deepEqual((await saveForm('./images/plain.png')).ids, []);
    assert.deepEqual((await saveForm('')).ids, []);
    assert.deepEqual(await saveForm(clock), {
        downloads: [['/widgets/clock/clock_analog.html', 'builtin']],
        ids: ['default'],
    });
});

it('keeps panel and legacy device widget parameters separate', async () => {
    const state = { state: 'BACKGROUND_URL', commonRole: 'const', value: `${clock}?key=device` };
    const views = [{ devices: [{ states: [state] }] }];
    const panel = './../iqontrol.meta/userimages/userwidgets/custom.html?key=panel';
    assert.deepEqual(await createForm(0, views)(panel), {
        downloads: [['/widgets/clock/clock_analog.html', 'builtin'], ['/userwidgets/custom.html', 'user']],
        ids: ['device', 'panel'],
    });
});

it('preserves older views without panel fields or device states', async () => {
    const views = [{ commonName: 'old', devices: [{}] }];
    assert.deepEqual(await createForm(0, views)(), { downloads: [], ids: [] });
});

it('skips widget loading for empty, ordinary and dynamic backgrounds', async () => {
    const saveForm = createForm();
    for (const [value, role] of [['', 'const'], ['./images/plain.png', 'const'], [clock, 'state']]) {
        assert.deepEqual(await saveForm(value, role), { downloads: [], ids: [] });
    }
});
