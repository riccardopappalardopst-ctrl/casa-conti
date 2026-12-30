ALTER TABLE stays ADD COLUMN children_under_ten INTEGER NOT NULL DEFAULT 0
  CHECK (children_under_ten >= 0 AND
    (children_under_ten = 0 OR (guests IS NOT NULL AND children_under_ten <= guests)));
