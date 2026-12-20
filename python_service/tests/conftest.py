import os
import sys

# Let tests import app, metrics, etc. from the service folder.
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
