from sqlalchemy.orm import Session
from fastapi import Depends
from app.database.session import get_db
from app.core.security import verify_api_key

# Standard dependency exports
db_dependency = Depends(get_db)
api_key_dependency = Depends(verify_api_key)
