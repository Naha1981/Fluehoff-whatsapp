const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');

function logOrder(clientId, customerPhone, orderData) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

  const filePath = path.join(DATA_DIR, `${clientId}-orders.jsonl`);
  const entry = {
    timestamp: new Date().toISOString(),
    customerPhone,
    ...orderData,
  };
  fs.appendFileSync(filePath, JSON.stringify(entry) + '\n');
  return entry;
}

module.exports = { logOrder };
