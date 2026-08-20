#!/bin/bash
export NX_DAEMON=false

echo "Scaffolding gateway-service..."
npx nx g @nx/nest:application --name=gateway-service --directory=apps/gateway-service --linter=eslint --unitTestRunner=jest --interactive=false

echo "Scaffolding ingestion-service..."
npx nx g @nx/nest:application --name=ingestion-service --directory=apps/ingestion-service --linter=eslint --unitTestRunner=jest --interactive=false

echo "Scaffolding profile-service..."
npx nx g @nx/nest:application --name=profile-service --directory=apps/profile-service --linter=eslint --unitTestRunner=jest --interactive=false

echo "Scaffolding segmentation-service..."
npx nx g @nx/nest:application --name=segmentation-service --directory=apps/segmentation-service --linter=eslint --unitTestRunner=jest --interactive=false

echo "Scaffolding template-service..."
npx nx g @nx/nest:application --name=template-service --directory=apps/template-service --linter=eslint --unitTestRunner=jest --interactive=false

echo "Scaffolding campaign-service..."
npx nx g @nx/nest:application --name=campaign-service --directory=apps/campaign-service --linter=eslint --unitTestRunner=jest --interactive=false

echo "Scaffolding push-channel-service..."
npx nx g @nx/nest:application --name=push-channel-service --directory=apps/push-channel-service --linter=eslint --unitTestRunner=jest --interactive=false

echo "Scaffolding email-channel-service..."
npx nx g @nx/nest:application --name=email-channel-service --directory=apps/email-channel-service --linter=eslint --unitTestRunner=jest --interactive=false

echo "Scaffolding reporting-service..."
npx nx g @nx/nest:application --name=reporting-service --directory=apps/reporting-service --linter=eslint --unitTestRunner=jest --interactive=false

echo "All apps generated successfully."
