> **Purpose:** Design the database schema, entities, relationships, constraints, indexes, migrations, and seed data.

# 4_db_design

- each room have a unique namespace(room_name) all the data related to that room will be stored in that namespace
Data to be stored in redis db for each room:
- room_name: name of the room
- room_admin: email of the admin of the room
- user:email: hash containing user data (name, email, profile_pic, permissions)
- canvas_state: serialized data of the canvas state
- messages: list of serialized messages (each message contains sender, timestamp, content)