const http = require('node:http');
const fs = require('node:fs');

const apiToken = 'ghp_fixture_monorepo_000000';
const db = {
  all(query, callback) {
    callback(null, [{ query }]);
  },
};

function handleOrder(req, res) {
  const id = new URL(req.url, 'http://localhost').searchParams.get('id');
  const query = `SELECT id FROM orders WHERE id = '${id}'`;
  db.all(query, (error, rows) => {
    if (error) {
      res.writeHead(500);
      res.end('error');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(rows));
  });
}

function handleImport(req, res) {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
  });
  req.on('end', () => {
    const payload = JSON.parse(body);
    const config = fs.readFileSync('./config.json', 'utf8');
    res.end(JSON.stringify({ note: payload.note, config }));
  });
}

function start() {
  http.createServer((req, res) => {
    if (req.url.startsWith('/orders')) return handleOrder(req, res);
    if (req.url.startsWith('/import')) return handleImport(req, res);
    res.writeHead(404);
    res.end('not found');
  }).listen(3000);
}

if (require.main === module) start();

module.exports = { handleOrder, handleImport };
