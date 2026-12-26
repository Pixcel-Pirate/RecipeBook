-- Permission checks for shared-books.sql. Run against a scratch database after applying it: psql -f shared-books.test.sql
-- Lines after "ON_ERROR_STOP 0" must each fail with the error named in the comment.
\set ON_ERROR_STOP 1
set role anon;
select (rb_create_book('Family', 'Pix'))::jsonb as o \gset
select :'o'::jsonb->>'key' as ok \gset
select rb_invite(:'ok', 'viewer') as vcode \gset
select rb_invite(:'ok', 'editor') as ecode \gset
select (rb_join(:'vcode', 'Sam')::jsonb->>'key') as vk \gset
select (rb_join(:'ecode', 'Lee')::jsonb->>'key') as ek \gset
select rb_push(:'ek', '[{"id":"r1","kind":"recipe","data":{"title":"Soup"}}]');
select json_array_length(rb_pull(:'vk')->'items') = 1 as viewer_sees;
select rb_info(:'vk')->'members';
\set ON_ERROR_STOP 0
select rb_push(:'vk', '[{"id":"r2","kind":"recipe","data":{}}]'); -- view only
select rb_join(:'vcode', 'again'); -- already used
select * from rb_items; -- permission denied
select rb_invite(:'ek', 'editor'); -- only the owner
select rb_pull('nope'); -- not a member
