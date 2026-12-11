// 介護日記 — SQLite のテーブルの形（lib/sqlite-db.js が使う）
// 列: [JS の名前, 列の名前, 型]。ここにない項目も extra 列（JSON）に入るので失われない。
'use strict';

const common = (extra) => [
  ['createdAt', 'created_at', 'text'],
  ['updatedAt', 'updated_at', 'text'],
  ['deletedAt', 'deleted_at', 'text'],
  ...extra,
];

// ユニットごとの記録（data/units/<id>/kaigo.db）
const UNIT = {
  collections: {
    patients: [
      ['id', 'id', 'text'],
      ['slot', 'slot', 'int'],
      ['name', 'name', 'text'],
      ['kana', 'kana', 'text'],
      ['room', 'room', 'text'],
      ['memo', 'memo', 'text'],
      ...common([['formerSlot', 'former_slot', 'int']]),
    ],
    notes: [
      ['id', 'id', 'text'],
      ['date', 'date', 'text'],
      ['time', 'time', 'text'],
      ['patientId', 'patient_id', 'text'],
      ['category', 'category', 'text'],
      ['important', 'important', 'bool'],
      ['author', 'author', 'text'],
      ['text', 'text', 'text'],
      ['media', 'media', 'json'],
      ['createdBy', 'created_by', 'text'], // 書いたアカウント（ほかのユニット・看護師など）
      ...common([
        ['deletedWithPatient', 'deleted_with_patient', 'text'],
        ['deletedBefore', 'deleted_before', 'bool'],
        ['tr', 'tr', 'json'],
        ['trState', 'tr_state', 'text'],
      ]),
    ],
    events: [
      ['id', 'id', 'text'],
      ['date', 'date', 'text'],
      ['time', 'time', 'text'],
      ['title', 'title', 'text'],
      ['patientId', 'patient_id', 'text'],
      ['repeat', 'repeat', 'text'],
      ['until', 'until', 'text'],
      ['memo', 'memo', 'text'],
      ['createdBy', 'created_by', 'text'],
      ...common([
        ['deletedWithPatient', 'deleted_with_patient', 'text'],
        ['deletedBefore', 'deleted_before', 'bool'],
        ['tr', 'tr', 'json'],
        ['trState', 'tr_state', 'text'],
      ]),
    ],
  },
  maps: ['settings'],
  indexes: [
    'CREATE INDEX IF NOT EXISTS notes_date ON notes(date);',
    'CREATE INDEX IF NOT EXISTS notes_patient ON notes(patient_id, date);',
    'CREATE INDEX IF NOT EXISTS events_date ON events(date);',
  ],
};

// 看護師のページ（data/nurse/kaigo.db）
const NURSE = {
  collections: {
    cares: [
      ['id', 'id', 'text'],
      ['unit', 'unit', 'text'],
      ['patientId', 'patient_id', 'text'],
      ['title', 'title', 'text'],
      ['detail', 'detail', 'text'],
      ['freq', 'freq', 'text'],
      ['every', 'every', 'int'],
      ['days', 'days', 'json'],
      ['perDay', 'per_day', 'int'],
      ['startDate', 'start_date', 'text'],
      ['reviewDate', 'review_date', 'text'],
      ['logs', 'logs', 'json'], // 実施の記録
      ['createdBy', 'created_by', 'text'],
      ['createdAt', 'created_at', 'text'],
      ['updatedAt', 'updated_at', 'text'],
      ['updatedBy', 'updated_by', 'text'],
      ['endedAt', 'ended_at', 'text'],
      ['endDate', 'end_date', 'text'],
      ['endReason', 'end_reason', 'text'],
      ['endNote', 'end_note', 'text'],
      ['endedBy', 'ended_by', 'text'],
    ],
    bowel: [
      ['id', 'id', 'text'],
      ['unit', 'unit', 'text'],
      ['patientId', 'patient_id', 'text'],
      ['date', 'date', 'text'],
      ['time', 'time', 'text'],
      ['kind', 'kind', 'text'],
      ['amount', 'amount', 'text'],
      ['text', 'text', 'text'],
      ['author', 'author', 'text'],
      ['at', 'at', 'text'],
    ],
  },
  maps: ['people', 'settings'], // people: "ユニットID:利用者ID" → { memo, ladder, ... }
  indexes: [
    'CREATE INDEX IF NOT EXISTS cares_person ON cares(unit, patient_id);',
    'CREATE INDEX IF NOT EXISTS bowel_person ON bowel(unit, patient_id, date);',
  ],
};

// ログインのアカウントと、ログイン中の端末（data/system.db）
const SYSTEM = {
  collections: {
    accounts: [
      ['id', 'id', 'text'],
      ['role', 'role', 'text'],
      ['unit', 'unit', 'text'],
      ['name', 'name', 'text'],
      ['salt', 'salt', 'text'],
      ['hash', 'hash', 'text'], // パスワードは scrypt のハッシュだけ
      ['mustChange', 'must_change', 'bool'],
    ],
  },
  maps: ['sessions'], // sha256(トークン) → { id, expires }
  indexes: [],
};

module.exports = { UNIT, NURSE, SYSTEM };
