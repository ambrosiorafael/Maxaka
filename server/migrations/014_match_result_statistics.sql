ALTER TABLE match_results
  ADD COLUMN correct_answers INT UNSIGNED NULL,
  ADD COLUMN completed_cards INT UNSIGNED NULL;
