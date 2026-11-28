-- Dedicated illustrated scenes for character introduction tasks.
update achievements
set photo_url = replace(photo_url, '-v1.webp', '-v2.webp')
where id in ('bar-45-social', 'bar-46-social', 'bar-47-social', 'bar-48-social', 'bar-49-social', 'bar-50-social', 'bar-51-social', 'bar-52-social', 'bar-53-social');
