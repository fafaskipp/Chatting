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

// 看護師のページ（data/nurse/kaigo.db）— チェックリスト・メモ・履歴
// 日時は「YYYY-MM-DD HH:mm」（施設の時計）。データは消さない（終了・取消は印をつけるだけ）
const NURSE_VERSION = 2;
const NURSE = {
  collections: {
    // 作業（処置・薬・排便・その他…）。終了したら ended_at が入り、履歴に出る
    tasks: [
      ['id', 'id', 'text'],
      ['unit', 'unit', 'text'],
      ['patientId', 'patient_id', 'text'],
      ['category', 'category', 'text'],
      ['text', 'text', 'text'],
      ['slot', 'slot', 'text'], // asa / hiru / yu / time / neru
      ['time', 'time', 'text'], // slot が time のときの HH:mm
      ['repeat', 'repeat', 'text'], // daily / today / 3d / 1w
      ['startDate', 'start_date', 'text'],
      ['untilDate', 'until_date', 'text'], // 期間の最後の日（daily はなし）
      ['photos', 'photos', 'json'], // [{ file, at, author }]
      ['createdAt', 'created_at', 'text'],
      ['createdBy', 'created_by', 'text'],
      ['updatedAt', 'updated_at', 'text'],
      ['updatedBy', 'updated_by', 'text'],
      ['endedAt', 'ended_at', 'text'],
      ['endReason', 'end_reason', 'text'], // healed / stopped / period
      ['endedBy', 'ended_by', 'text'],
    ],
    // 看護のメモ（直せるが、消せない）
    memos: [
      ['id', 'id', 'text'],
      ['unit', 'unit', 'text'],
      ['patientId', 'patient_id', 'text'],
      ['type', 'type', 'text'],
      ['text', 'text', 'text'],
      ['photos', 'photos', 'json'],
      ['createdAt', 'created_at', 'text'],
      ['author', 'author', 'text'],
      ['updatedAt', 'updated_at', 'text'],
      ['updatedBy', 'updated_by', 'text'],
    ],
    // 分類（作業）とメモの種類。みんなで使う。消したときは deleted_at だけ
    categories: [
      ['id', 'id', 'text'],
      ['kind', 'kind', 'text'], // task / memo
      ['name', 'name', 'text'],
      ['sort', 'sort', 'int'],
      ['createdAt', 'created_at', 'text'],
      ['createdBy', 'created_by', 'text'],
      ['deletedAt', 'deleted_at', 'text'],
    ],
  },
  maps: ['settings'],
  // 増えつづける記録は、直接 INSERT で書く（全部をメモリに持たない）
  rawTables: [
    `CREATE TABLE IF NOT EXISTS task_done (
      id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, date TEXT NOT NULL, done_at TEXT NOT NULL,
      author TEXT, account TEXT, undone_at TEXT, undone_by TEXT);`,
    `CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, account TEXT, author TEXT, action TEXT NOT NULL,
      entity TEXT, entity_id TEXT, before TEXT, after TEXT);`,
  ],
  indexes: [
    'CREATE INDEX IF NOT EXISTS tasks_person ON tasks(unit, patient_id);',
    'CREATE INDEX IF NOT EXISTS memos_person ON memos(unit, patient_id);',
    'CREATE INDEX IF NOT EXISTS task_done_date ON task_done(date, task_id);',
    'CREATE INDEX IF NOT EXISTS audit_entity ON audit_log(entity, entity_id);',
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

module.exports = { UNIT, NURSE, NURSE_VERSION, SYSTEM };
