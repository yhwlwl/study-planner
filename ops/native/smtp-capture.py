import smtpd,asyncore,pathlib,sys,json,os
root=pathlib.Path(sys.argv[1]);out=root/'captured-mail.private.jsonl'
class Capture(smtpd.SMTPServer):
 def process_message(self,peer,mailfrom,rcpttos,data,**kwargs):
  with open(out,'a') as f:
   os.chmod(str(out),0o600);f.write(json.dumps({'mail':data.decode('utf-8','replace') if isinstance(data,bytes) else data})+'\n');f.flush();os.fsync(f.fileno())
Capture(('127.0.0.1',18849),None);asyncore.loop()
