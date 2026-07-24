> **Purpose:** Define the product vision, problem statement, users, requirements, scope, and success criteria. This document is the single source of truth for what is being built.

# 1_requirements

# MVP for Canvas Meet

## Philosophy : Ease of sharing ideas and collaboration
## Problem it solves : Teaching, learning, brainstorming and sharing ideas seamlessly

---

## Features/Flow
1. admin login with google oauth to create live room session (with room name) with the following features
    1. shared whiteboard canvas (for drawing + writing)
    2. live audio + live video;
    3. real time messaging
2. now admin can generate secure invite link (contains jwt) to share room with others 
3. others use this link to request join (after login with google oauth), the admin should accept there request to join room
4. admin controls permissions of who can have editing canvas, audio, video and messaging rights 
5. if all the users left the room the room gets discarded

# Technology
1. exclidraw react component for canvas
2. fastapi websockets for shared canvas and messaging
3. redis db for storing room state (canvas, messages etc.) and user state
1. Livekit for video, audio sharing
4. JWT for authorization of shared links and users
5. fastapi backend
6. react frontend SPA