#!/usr/bin/env node
import { App, Tags } from 'aws-cdk-lib';
import { TorqqStack } from '../lib/torqq-stack';

const app = new App();

const stack = new TorqqStack(app, 'TorqqStack', {
  env: {
    account: process.env.TORQQ_ACCOUNT ?? '075820824782',
    region: 'ap-south-1',
  },
  description: 'TORQQ platform: EC2 (backend + Next.js apps) behind CloudFront',
});

Tags.of(stack).add('Project', 'torqq');
