import fs from 'node:fs';

const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const failures = [];
const assert = (condition, message) => { if (!condition) failures.push(message); };

assert(app.includes('document.addEventListener(\'submit\', handleSubmit, true)'), 'Form submission must be delegated from document capture phase.');
assert(!app.includes('appRoot.addEventListener(\'submit\', handleSubmit)'), 'The app-root-only submit listener must not return.');
assert(app.includes("if (action === 'gallery-open') { await openGalleryLightbox(button); return; }"), 'Gallery open action is missing.');
assert(app.includes("if (action === 'gallery-close') { closeGalleryLightbox(); return; }"), 'Gallery close action is missing.');
assert(app.includes("if (event.key === 'Escape')"), 'Escape key close behavior is missing.');
assert(app.includes("if (!event.target.closest('.gallery-lightbox-image, .gallery-lightbox-video, .gallery-lightbox-close')) closeGalleryLightbox();"), 'Outside-image click close behavior is missing.');
assert(app.includes("await api('/api/admin/users'"), 'Create-user API call is missing.');
assert(app.includes('`/api/admin/users/${form.dataset.id}`'), 'Update-user API call is missing.');
assert(app.includes("await api(`/api/admin/settings/${currentSettingsTab}`"), 'Settings API write is missing.');
assert(app.includes("const persistedRows = await api('/api/admin/settings')"), 'Settings read-after-write verification is missing.');

const submitPart = app.slice(app.indexOf('async function handleSubmit'), app.indexOf('async function handleClick'));
const types = [...new Set([...app.matchAll(/data-form=["']([^"']+)["']/g)].map(match => match[1]).filter(value => !value.startsWith('${')))];
const branches = new Set([...submitPart.matchAll(/type === '([^']+)'/g)].map(match => match[1]));
for (const type of types) assert(branches.has(type), `Form type "${type}" has no submit handler.`);

assert(css.includes('.gallery-lightbox.is-open'), 'Gallery lightbox open transition is missing.');
assert(css.includes('backdrop-filter:blur(18px)'), 'Gallery lightbox background blur is missing.');
assert(css.includes('object-fit:contain'), 'Gallery lightbox must show the full image without cropping.');
assert(css.includes('overflow-wrap:anywhere'), 'Image captions need long-text wrapping protection.');

if (failures.length) {
  console.error('UI wiring checks failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`UI wiring checks passed (${types.length} form types, modal delegation, user/settings flows, gallery lightbox).`);
}
