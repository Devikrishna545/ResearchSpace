import re
def normalize_title(title:str)->str: return re.sub(r'\W+',' ',title.lower()).strip()
def tokenize(text:str)->list[str]: return re.findall(r'[a-zA-Z0-9]+',text.lower())
