// The script pages load: the box (panel.js) and the picker as one, since pages take a single file.
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');
module.exports = `(() => {\n${read('panel.js')}\n${read('picker.js')}\n})();\n`;
