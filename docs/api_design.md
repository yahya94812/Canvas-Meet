- Fastapi directory structure
backend/
    main.py
    app/
        routes/
                __init__.py
                auth.py
                other routes...
        helper modules... 

# OAuth flow
1. login/
    - Frontend -> Google Auth Server
    - Google Auth Server -> Frontend (auth code)
    - Frontend -> Backend (auth code)
    - Backend -> Google Auth Server (auth code + client secret)
    - Google Auth Server -> Backend (access token)
    - Backend -> Google API (access token) -> user data (name, email, profile_pic_url)
    - Backend -> Database (user data: name, email, profile_pic_url)
    - Backend issues JWT and sends it to Frontend (JWT contains user email as user_id)



    
