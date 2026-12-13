const express = require('express');
const router  = express.Router();
const auth    = require('../middleware/auth');
const Unit    = require('../models/Unit');
const Product = require('../models/Product');
const { parseNonEmptyString, parseOrder } = require('../lib/validate');

// GET /api/units — لیست همه واحدها
router.get('/', auth, async (req, res) => {
  const units = await Unit.find().sort({ order: 1, name: 1 });
  res.json(units);
});

// POST /api/units — افزودن واحد جدید (هر کاربر لاگین‌شده)
router.post('/', auth, async (req, res, next) => {
  try {
    const { name } = req.body;
    const cleanName = parseNonEmptyString(name, { maxLength: 30 });
    if (!cleanName)
      return res.status(400).json({ message: 'Name der Einheit erforderlich' });

    const exists = await Unit.findOne({ name: cleanName });
    if (exists) return res.status(400).json({ message: 'Diese Einheit existiert bereits' });

    const unit = await Unit.create({ name: cleanName });
    res.status(201).json(unit);
  } catch (err) {
    if (err.code === 11000) return res.status(400).json({ message: 'Diese Einheit existiert bereits' });
    next(err);
  }
});

// PUT /api/units/:id — ویرایش (فقط ادمین)
router.put('/:id', auth, async (req, res, next) => {
  try {
    if (req.user.role !== 'admin')
      return res.status(403).json({ message: 'Nur Admins dürfen Einheiten bearbeiten' });

    const oldUnit = await Unit.findById(req.params.id);
    if (!oldUnit) return res.status(404).json({ message: 'Einheit nicht gefunden' });

    const { name, order } = req.body;
    const updates = {};
    if (name !== undefined) {
      const cleanName = parseNonEmptyString(name, { maxLength: 30 });
      if (!cleanName) return res.status(400).json({ message: 'Name der Einheit erforderlich' });
      updates.name = cleanName;
    }
    if (order !== undefined) {
      const cleanOrder = parseOrder(order);
      if (cleanOrder === null) {
        return res.status(400).json({ message: 'Ungültiger Wert für order. Erwartet wird eine ganze Zahl.' });
      }
      updates.order = cleanOrder;
    }

    // DATA-001: Vor dem Umbenennen prüfen, ob die Ziel-Einheit bei einem Produkt
    // eine Unique-Index-Kollision ({ name, isBio, unit }) auslösen würde.
    if (updates.name && updates.name !== oldUnit.name) {
      const betroffeneProdukte = await Product.find({ unit: oldUnit.name })
        .select('name isBio')
        .lean();
      if (betroffeneProdukte.length > 0) {
        const kollision = await Product.findOne({
          unit: updates.name,
          $or: betroffeneProdukte.map(p => ({ name: p.name, isBio: !!p.isBio }))
        }).select('_id name').lean();
        if (kollision) {
          return res.status(409).json({
            message: `Umbenennung nicht möglich: Produkt "${kollision.name}" existiert bereits mit der Einheit "${updates.name}".`
          });
        }
      }
    }

    const unit = await Unit.findByIdAndUpdate(req.params.id, updates, { returnDocument: 'after', runValidators: true });

    if (updates.name && updates.name !== oldUnit.name) {
      await Product.updateMany({ unit: oldUnit.name }, { unit: updates.name });
    }

    res.json(unit);
  } catch (err) {
    if (err.code === 11000) return res.status(400).json({ message: 'Diese Einheit existiert bereits' });
    next(err);
  }
});

// DELETE /api/units/:id — حذف (فقط ادمین، فقط اگر هیچ محصول فعالی از آن استفاده نکند)
router.delete('/:id', auth, async (req, res) => {
  if (req.user.role !== 'admin')
    return res.status(403).json({ message: 'Nur Admins dürfen Einheiten löschen' });

  const unit = await Unit.findById(req.params.id);
  if (!unit) return res.status(404).json({ message: 'Einheit nicht gefunden' });

  const inUse = await Product.countDocuments({ unit: unit.name, isActive: true });
  if (inUse > 0) {
    return res.status(400).json({
      message: `Diese Einheit wird von ${inUse} Produkt(en) verwendet. Bitte zuerst diese Produkte ändern.`
    });
  }

  await Unit.findByIdAndDelete(req.params.id);
  res.json({ message: '🗑️ Einheit gelöscht' });
});

module.exports = router;
