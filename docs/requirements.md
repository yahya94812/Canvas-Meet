# MVP for Canvas Meet

## Philosophy : Ease of sharing ideas and collaboration
## Problem it solves : Teaching, learning, brainstorming and sharing ideas seamlessly

---

## Features/Flow
1. admin uses google oauth to create live room session (with room name) with the following features
    1. shared whiteboard canvas (for drawing + writing)
    2. live audio + live video;
    3. real time messaging
2. now admin can generate secure invite link (contains jwt) to share room with others 
3. others use this link to request join, after entering there name; the admin should accept there request to join room
4. admin controls permissions of who can have editing canvas, audio, video and messaging rights 
5. if all the users left the room the room gets discarded

# Technology
1. webRTC for video, audio
2. web sockets for messaging
3. realtime db for actual realtime canvas; from fire base
4. JWT for authorization of shared links and for user accounts
5. fast api back end in docker container; handle everything