'use strict';
//
// Gezielte Unit-Tests für Audit-Batch-1:
//   - REL-001: /api/health prüft in production die MongoDB-Verbindung (503 vs 200)
//   - API-001: Unbekannte /api/*-Pfade liefern JSON-404 statt index.html (200);
//              Kategorie-/Einheitsnamen prüfen Schema-Längengrenzen (60 / 30)
//   - DATA-001: PUT /api/units/:id bricht bei Produkt-Kollision mit 409 ab,
//               ohne die Einheit vorher umzubenennen
//
const test     = require('node:test');
const assert   = require('node:assert/strict');
const http     = require('node:http');
const mongoose = require('mongoose');
const jwt      = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-secret-mindestens-32-zeichen-lang-ok';

const app      = require('../../app');
const User     = require('../../models/User');
const Unit     = require('../../models/Unit');
const Category = require('../../models/Category');
const Product  = require('../../models/Product');

function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer(app);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      resolve({ srv, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

function stopServer(srv) {
  return new Promise((resolve) => { srv.close(resolve); });
}

async function fetchJson(baseUrl, path, options = {}) {
  const res = await fetch(baseUrl + path, options);
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = null; }
  return { status: res.status, contentType, body, text };
}

function stubAdminAuth() {
  const origFindById = User.findById;
  User.findById = () => ({
    select: async () => ({
      _id: '507f1f77bcf86cd799439011',
      username: 'admin',
      name: 'Admin',
      role: 'admin',
      isActive: true,
      tokenVersion: 0
    })
  });
  const token = jwt.sign(
    { id: '507f1f77bcf86cd799439011', tv: 0 },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
  return {
    token,
    restore: () => { User.findById = origFindById; }
  };
}

test('REL-001: /api/health liefert in production 503 ohne DB und 200 mit DB', async () => {
  const { srv, baseUrl } = await startServer();
  const origEnv = process.env.NODE_ENV;
  const origReadyDesc = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');

  try {
    process.env.NODE_ENV = 'production';

    Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });
    const down = await fetchJson(baseUrl, '/api/health');
    assert.equal(down.status, 503);
    assert.equal(down.body.status, 'error');
    assert.equal('env' in down.body, false);

    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
    const up = await fetchJson(baseUrl, '/api/health');
    assert.equal(up.status, 200);
    assert.equal(up.body.status, 'ok');

    process.env.NODE_ENV = 'test';
    Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });
    const inTest = await fetchJson(baseUrl, '/api/health');
    assert.equal(inTest.status, 200);
    assert.equal(inTest.body.status, 'ok');
  } finally {
    process.env.NODE_ENV = origEnv;
    if (origReadyDesc) {
      Object.defineProperty(mongoose.connection, 'readyState', origReadyDesc);
    } else {
      delete mongoose.connection.readyState;
    }
    await stopServer(srv);
  }
});

test('API-001: unbekannte /api/*-Pfade liefern JSON-404 statt index.html', async () => {
  const { srv, baseUrl } = await startServer();
  try {
    const getRes = await fetchJson(baseUrl, '/api/nicht-vorhanden');
    assert.equal(getRes.status, 404);
    assert.match(getRes.contentType, /application\/json/);
    assert.equal(getRes.body.message, 'Route nicht gefunden');

    const postRes = await fetchJson(baseUrl, '/api/nicht-vorhanden', { method: 'POST' });
    assert.equal(postRes.status, 404);
    assert.match(postRes.contentType, /application\/json/);
  } finally {
    await stopServer(srv);
  }
});

test('API-001: Kategorien (>60) und Einheiten (>30) werden vor DB-Zugriff mit 400 abgelehnt', async () => {
  const { srv, baseUrl } = await startServer();
  const authStub = stubAdminAuth();
  const origCatFind = Category.findOne;
  const origUnitFind = Unit.findOne;
  let dbTouched = false;
  Category.findOne = async () => { dbTouched = true; return null; };
  Unit.findOne = async () => { dbTouched = true; return null; };

  try {
    const catRes = await fetchJson(baseUrl, '/api/categories', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${authStub.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ name: 'K'.repeat(61) })
    });
    assert.equal(catRes.status, 400);

    const unitRes = await fetchJson(baseUrl, '/api/units', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${authStub.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ name: 'U'.repeat(31) })
    });
    assert.equal(unitRes.status, 400);
    assert.equal(dbTouched, false);
  } finally {
    Category.findOne = origCatFind;
    Unit.findOne = origUnitFind;
    authStub.restore();
    await stopServer(srv);
  }
});

test('DATA-001: PUT /api/units/:id lehnt Umbenennung bei Produkt-Kollision mit 409 ab ohne Unit zu ändern', async () => {
  const { srv, baseUrl } = await startServer();
  const authStub = stubAdminAuth();

  const origUnitById   = Unit.findById;
  const origUnitUpdate = Unit.findByIdAndUpdate;
  const origProdFind   = Product.find;
  const origProdOne    = Product.findOne;
  const origProdUpdate = Product.updateMany;

  let unitMutated = false;
  let prodMutated = false;

  Unit.findById = async () => ({ _id: 'u1', name: 'Kiste', order: 1 });
  Unit.findByIdAndUpdate = async () => { unitMutated = true; return { _id: 'u1', name: 'Box', order: 1 }; };
  Product.find = () => ({
    select: () => ({
      lean: async () => [{ name: 'Apfel', isBio: false }]
    })
  });
  Product.findOne = () => ({
    select: () => ({
      lean: async () => ({ _id: 'p2', name: 'Apfel' })
    })
  });
  Product.updateMany = async () => { prodMutated = true; };

  try {
    const res = await fetchJson(baseUrl, '/api/units/u1', {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${authStub.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ name: 'Box' })
    });
    assert.equal(res.status, 409);
    assert.match(res.body.message, /Apfel/);
    assert.equal(unitMutated, false, 'Unit darf bei Kollision nicht geändert werden');
    assert.equal(prodMutated, false, 'Product.updateMany darf bei Kollision nicht laufen');
  } finally {
    Unit.findById = origUnitById;
    Unit.findByIdAndUpdate = origUnitUpdate;
    Product.find = origProdFind;
    Product.findOne = origProdOne;
    Product.updateMany = origProdUpdate;
    authStub.restore();
    await stopServer(srv);
  }
});
