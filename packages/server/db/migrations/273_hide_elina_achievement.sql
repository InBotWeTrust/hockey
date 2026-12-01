-- Hide Elina's introduction without deleting progress or previously granted rewards.
update achievements set availability='hidden',updated_at=now() where id='bar-53-social';
