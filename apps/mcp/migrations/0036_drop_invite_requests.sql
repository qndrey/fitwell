-- Sign-up is open: there is no waiting list any more. Drops the requests (their addresses and IP addresses) with it.
DROP INDEX IF EXISTS invite_requests_ip;
DROP TABLE IF EXISTS invite_requests;
