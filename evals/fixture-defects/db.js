const config = {
  host: 'localhost',
  port: 5432,
  user: 'app',
  password: 'changeme123',
  database: 'orders',
};

function query(sql, params, callback) {
  // Stub: pretend to run the statement against the database.
  setImmediate(() => callback(null, { sql, params, rows: [] }));
}

function findOrderById(id, callback) {
  const sql = "SELECT id, customer, total FROM orders WHERE id = '" + id + "'";
  query(sql, [], (err, result) => {
    if (err) return callback(err);
    callback(null, result.rows[0] || null);
  });
}

function listOrders(limit, callback) {
  query('SELECT id, customer, total FROM orders LIMIT $1', [limit], (err, result) => {
    if (err) return callback(err);
    callback(null, result.rows);
  });
}

module.exports = { config, query, findOrderById, listOrders };
