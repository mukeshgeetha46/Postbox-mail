INSERT INTO users(name,email,password_hash) VALUES
  ('Alex Morgan','alex@example.test',crypt('MailDemo123!',gen_salt('bf',12))),
  ('Jamie Chen','jamie@example.test',crypt('MailDemo123!',gen_salt('bf',12)))
ON CONFLICT(email) DO NOTHING;
WITH message AS (
  INSERT INTO emails(id,sender_id,sender_address,sender_name,subject,body_html,body_text,is_draft,status,sent_at)
  SELECT '00000000-0000-4000-8000-000000000001',id,email,name,'Welcome to your mailbox',
    '<p>Hi Alex, your mailbox is ready. Try replying to this message or creating a label.</p>',
    'Hi Alex, your mailbox is ready. Try replying to this message or creating a label.',false,'sent',now()
  FROM users WHERE email='jamie@example.test' ON CONFLICT(id) DO NOTHING RETURNING id,sender_id
)
INSERT INTO user_emails(user_id,email_id,folder,is_read)
SELECT sender_id,id,'sent',true FROM message
UNION ALL SELECT users.id,message.id,'inbox',false FROM users,message WHERE users.email='alex@example.test';
INSERT INTO email_recipients(email_id,user_id,address,type)
SELECT '00000000-0000-4000-8000-000000000001',id,email,'to' FROM users WHERE email='alex@example.test'
ON CONFLICT(email_id,address) DO NOTHING;
INSERT INTO labels(user_id,name,color) SELECT id,'Personal','#7c3aed' FROM users WHERE email='alex@example.test' ON CONFLICT DO NOTHING;
INSERT INTO contacts(user_id,name,email) SELECT id,'Jamie Chen','jamie@example.test' FROM users WHERE email='alex@example.test' ON CONFLICT DO NOTHING;
WITH examples(id,subject,body,age,starred,important,read) AS (
  VALUES
  ('00000000-0000-4000-8000-000000000002'::uuid,'Planning for next week','I have put together an agenda for next week. Let me know what else you would like to cover.',interval '45 minutes',true,true,false),
  ('00000000-0000-4000-8000-000000000003'::uuid,'Your notes from our conversation','Thanks for taking the time to catch up. I will send the updated notes once they are ready.',interval '3 hours',false,false,false),
  ('00000000-0000-4000-8000-000000000004'::uuid,'Lunch on Friday?','Would you like to meet for lunch on Friday? There is a new place downtown I have been meaning to try.',interval '1 day',false,false,true),
  ('00000000-0000-4000-8000-000000000005'::uuid,'The reading list','Here are a few ideas for our next book. Let me know which one sounds interesting.',interval '3 days',true,false,true)
), messages AS (
  INSERT INTO emails(id,sender_id,sender_address,sender_name,subject,body_html,body_text,is_draft,status,sent_at,created_at)
  SELECT x.id,u.id,u.email,u.name,x.subject,'<p>'||x.body||'</p>',x.body,false,'sent',now()-x.age,now()-x.age
  FROM examples x CROSS JOIN users u WHERE u.email='jamie@example.test' ON CONFLICT(id) DO NOTHING RETURNING id,sender_id
), mailboxes AS (
  INSERT INTO user_emails(user_id,email_id,folder,is_read,is_starred,is_important)
  SELECT sender_id,id,'sent',true,false,false FROM messages
  UNION ALL
  SELECT u.id,m.id,'inbox',x.read,x.starred,x.important FROM messages m JOIN examples x ON x.id=m.id CROSS JOIN users u WHERE u.email='alex@example.test'
  RETURNING email_id
)
INSERT INTO email_recipients(email_id,user_id,address,type)
SELECT m.id,u.id,u.email,'to' FROM messages m CROSS JOIN users u WHERE u.email='alex@example.test' ON CONFLICT(email_id,address) DO NOTHING;
INSERT INTO companies(name,domain) VALUES('Demo company','example.test') ON CONFLICT(domain) DO NOTHING;
INSERT INTO mailboxes(company_id,email,created_at)
SELECT c.id,u.email,u.created_at
FROM users u JOIN companies c ON c.domain='example.test'
WHERE u.email IN ('alex@example.test','jamie@example.test')
ON CONFLICT(email) DO NOTHING;
UPDATE users u SET mailbox_id=b.id
FROM mailboxes b WHERE u.email=b.email AND u.email IN ('alex@example.test','jamie@example.test') AND u.role='user';
