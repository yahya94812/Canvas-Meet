# Auth
redis db, fast api backend, jwt, google oauth
react <-> fast api <-> redis db
all of the above components are connected through web sockets
on any user event, the fast api backend first checks user permissions and if it is it will intently broadcast the event to all the other users in the room through web sockets, then update the redis db as a backup.

1. admin completes OAuth
2. it's email is stored in the redis database until the room is live (temporary)
3. if he generates a invite link, his email as jwt present in the link
4. notice that the rooms are uniquely identified by the email of the admin
5. 
