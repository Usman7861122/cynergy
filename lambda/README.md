# Form handler (AWS Lambda)

Receives the Contact, Careers and Appointment forms from cynergypt.com and emails them with Amazon SES.

- Lambda: `cynergy-form-handler` (us-east-1, Node 22), with a public Function URL (CORS: cynergypt.com only)
- From: `noreply@ironhealthsolutions.com` (verified SES identity)
- To: set in the Lambda environment variable `TO` (comma-separated)
- Bot traps: hidden field `company_website`, a minimum fill time (2.5 s), and a link limit in messages. Bots get a fake "ok".
- Resumes are sent as an email attachment (PDF, DOC, DOCX, up to 4 MB).

Change the recipients:
`aws lambda update-function-configuration --function-name cynergy-form-handler --environment file://env.json`
(keep all the other variables in the file: TO, FROM, SES_REGION, ALLOWED_ORIGINS)

Update the code:
`zip fn.zip index.mjs && aws lambda update-function-code --function-name cynergy-form-handler --zip-file fileb://fn.zip`
